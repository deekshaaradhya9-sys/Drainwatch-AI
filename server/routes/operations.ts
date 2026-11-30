import crypto from 'node:crypto';
import fs from 'node:fs';
import express from 'express';
import multer from 'multer';
import type { DatabaseSync } from 'node:sqlite';
import { ALLOWED_MIME_TYPES, getMaptilerApiKey, MAX_UPLOAD_BYTES } from '../config.ts';
import {
  optionalAuth,
  requireAuth,
  requireRole,
  resolveSafeStoragePath,
  signStorageUrl,
  validateImageMagicBytes,
  type AuthenticatedRequest,
} from '../security.ts';
import { compareBeforeAfterImagesWithGemini } from '../services/ai.ts';
import { detectDbscanHotspots } from '../services/hotspots.ts';
import { getPriorityWeights } from '../services/priority.ts';
import { getWeatherRiskContext } from '../services/weather.ts';
import { broadcastEvent } from '../ws.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

const ALLOWED_MAPTILER_STYLES = new Set(['streets-v2', 'streets-v2-dark']);
const TILE_CACHE_MAX_ENTRIES = 400;
const TILE_CACHE_TTL_MS = 30 * 60 * 1000;
const tileCache = new Map<string, { buffer: Buffer; contentType: string; expiresAt: number }>();

export function createOperationsRouter(db: DatabaseSync): express.Router {
  const router = express.Router();

  // Map Tile Provider Configuration (never exposes server API keys)
  router.get('/map/tile-config', (_req, res) => {
    const { key, source } = getMaptilerApiKey();
    const configured = Boolean(key);
    res.json({
      provider: 'maptiler',
      configured,
      mode: configured ? 'proxy' : 'unconfigured',
      key_source: source,
      tileUrlTemplate: '/api/map/tiles/{style}/{z}/{x}/{y}.png',
      styles: {
        light: 'streets-v2',
        dark: 'streets-v2-dark',
      },
      attribution:
        '&copy; <a href="https://www.maptiler.com/copyright/" target="_blank" rel="noreferrer">MapTiler</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>',
      tileSize: 512,
      zoomOffset: -1,
      minZoom: 1,
      maxZoom: 20,
    });
  });

  // Policy-compliant MapTiler Tile Proxy with validation & in-memory LRU cache
  router.get('/map/tiles/:style/:z/:x/:y.png', async (req, res) => {
    const style = String(req.params.style || '');
    if (!ALLOWED_MAPTILER_STYLES.has(style)) {
      res.status(400).json({ error: 'Unsupported map tile style.' });
      return;
    }

    const z = Number.parseInt(String(req.params.z), 10);
    const x = Number.parseInt(String(req.params.x), 10);
    const y = Number.parseInt(String(req.params.y), 10);
    const maxCoord = Number.isInteger(z) && z >= 0 && z <= 20 ? 2 ** z : 0;

    if (
      !Number.isInteger(z) ||
      z < 0 ||
      z > 20 ||
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      y < 0 ||
      x >= maxCoord ||
      y >= maxCoord
    ) {
      res.status(400).json({ error: 'Invalid tile coordinates.' });
      return;
    }

    const { key } = getMaptilerApiKey();
    if (!key) {
      res.status(503).json({
        error: 'MapTiler API key is not configured. Set MAPTILER_API_KEY in environment secrets.',
      });
      return;
    }

    const cacheKey = `${style}/${z}/${x}/${y}`;
    const now = Date.now();
    const cached = tileCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      // Refresh LRU insertion order
      tileCache.delete(cacheKey);
      tileCache.set(cacheKey, cached);
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(cached.buffer);
      return;
    }
    if (cached) {
      tileCache.delete(cacheKey);
    }

    try {
      const upstreamUrl = `https://api.maptiler.com/maps/${style}/${z}/${x}/${y}.png?key=${encodeURIComponent(key)}`;
      const upstreamHeaders: Record<string, string> = {
        Accept: 'image/png,image/webp,image/*,*/*;q=0.8',
        'User-Agent': 'DrainWatchAI/1.0 (Smart Urban Drainage Monitoring)',
      };
      const referer = req.headers.referer || req.headers.origin || process.env.APP_URL?.trim();
      if (referer && referer !== 'MY_APP_URL') {
        upstreamHeaders.Referer = String(referer);
      }

      const upstream = await fetch(upstreamUrl, {
        headers: upstreamHeaders,
        signal: AbortSignal.timeout(8000),
      });

      if (!upstream.ok) {
        const errContentType = upstream.headers.get('content-type') || '';
        let safeReason = '';
        if (!errContentType.startsWith('image/')) {
          const rawBody = await upstream.text().catch(() => '');
          safeReason = rawBody.split(key).join('[REDACTED]').trim().slice(0, 180);
        }
        if (upstream.status === 401 || upstream.status === 403) {
          res.status(upstream.status).json({
            error: safeReason
              ? `MapTiler returned HTTP ${upstream.status}: ${safeReason}`
              : `MapTiler returned HTTP ${upstream.status}. Verify that MAPTILER_API_KEY is valid, active, and has no conflicting Origin/Referer restrictions.`,
          });
          return;
        }
        res.status(502).json({
          error: safeReason
            ? `Map tile upstream returned HTTP ${upstream.status}: ${safeReason}`
            : `Map tile upstream returned HTTP ${upstream.status}.`,
        });
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'image/png';
      const arrayBuf = await upstream.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);

      if (tileCache.size >= TILE_CACHE_MAX_ENTRIES) {
        const oldestKey = tileCache.keys().next().value;
        if (oldestKey) tileCache.delete(oldestKey);
      }
      tileCache.set(cacheKey, { buffer, contentType, expiresAt: now + TILE_CACHE_TTL_MS });

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buffer);
    } catch {
      res.status(504).json({ error: 'Unable to reach MapTiler tile servers.' });
    }
  });

  // Safe MapTiler connectivity & key diagnostic (never exposes key)
  router.get('/map/tile-health', async (req, res) => {
    const { key, source } = getMaptilerApiKey();
    if (!key) {
      res.status(503).json({ configured: false, source, ok: false, error: 'MAPTILER_API_KEY is missing.' });
      return;
    }
    const keyMeta = {
      length: key.length,
      alphanumeric_only: /^[A-Za-z0-9_-]+$/.test(key),
      has_whitespace: /\s/.test(key),
      has_equals: key.includes('='),
      has_url_chars: /[/?&:]/.test(key),
      app_url_set: Boolean(process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'),
    };
    try {
      const headers: Record<string, string> = {
        'User-Agent': 'DrainWatchAI/1.0 (Smart Urban Drainage Monitoring)',
      };
      const referer = req.headers.referer || req.headers.origin || process.env.APP_URL?.trim();
      if (referer && referer !== 'MY_APP_URL') {
        headers.Referer = String(referer);
      }
      const probe = await fetch(
        `https://api.maptiler.com/maps/streets-v2/tiles.json?key=${encodeURIComponent(key)}`,
        { headers, signal: AbortSignal.timeout(6000) }
      );
      const bodyText = (await probe.text().catch(() => '')).split(key).join('[REDACTED]').slice(0, 240);

      let noRefererStatus: number | null = null;
      let noRefererDetail = '';
      if (!probe.ok) {
        const probeNoRef = await fetch(
          `https://api.maptiler.com/maps/streets-v2/tiles.json?key=${encodeURIComponent(key)}`,
          { signal: AbortSignal.timeout(6000) }
        );
        noRefererStatus = probeNoRef.status;
        noRefererDetail = (await probeNoRef.text().catch(() => '')).split(key).join('[REDACTED]').slice(0, 180);
      }

      res.status(probe.ok ? 200 : probe.status).json({
        configured: true,
        source,
        key_format: keyMeta,
        ok: probe.ok,
        status: probe.status,
        detail: probe.ok ? 'MapTiler streets-v2 TileJSON reachable' : bodyText,
        no_referer_status: noRefererStatus,
        no_referer_detail: noRefererDetail || undefined,
      });
    } catch (err) {
      res.status(504).json({
        configured: true,
        source,
        key_format: keyMeta,
        ok: false,
        error: err instanceof Error ? err.message : 'Network error',
      });
    }
  });

  // Reverse geocoding helper (uses MapTiler Geocoding if configured, fallback to Nominatim with proper User-Agent)
  router.get('/map/reverse-geocode', optionalAuth, async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
      return;
    }

    const { key } = getMaptilerApiKey();
    if (key) {
      try {
        const mtRes = await fetch(
          `https://api.maptiler.com/geocoding/${lng},${lat}.json?key=${encodeURIComponent(key)}&limit=1`,
          { signal: AbortSignal.timeout(5000) }
        );
        if (mtRes.ok) {
          const data = (await mtRes.json()) as { features?: Array<{ place_name?: string }> };
          const placeName = data.features?.[0]?.place_name;
          if (placeName) {
            res.json({ address: placeName, provider: 'maptiler' });
            return;
          }
        }
      } catch {
        // Fall through to Nominatim fallback
      }
    }

    try {
      const nomRes = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18`,
        {
          headers: { 'User-Agent': 'DrainWatchAI/1.0 (Smart Urban Drainage Monitoring)' },
          signal: AbortSignal.timeout(5000),
        }
      );
      if (nomRes.ok) {
        const data = (await nomRes.json()) as { display_name?: string };
        if (data.display_name) {
          res.json({
            address: data.display_name.split(',').slice(0, 4).join(', '),
            provider: 'nominatim',
          });
          return;
        }
      }
    } catch {
      // Allow manual entry on frontend
    }

    res.json({ address: null, provider: 'none' });
  });

  // Public/Authorized GIS Map Markers (anonymized PII!)
  router.get('/map/reports', optionalAuth, (req: AuthenticatedRequest, res) => {
    const modeDemo = req.query.mode === 'demo' || req.user?.is_demo ? 1 : 0;
    const category = req.query.category ? String(req.query.category) : '';
    const priority = req.query.priority ? String(req.query.priority) : '';
    const status = req.query.status ? String(req.query.status) : '';

    const where = ['is_demo = ?'];
    const params: Array<string | number> = [modeDemo];
    if (category) {
      where.push('category = ?');
      params.push(category);
    }
    if (priority) {
      where.push('priority_level = ?');
      params.push(priority);
    }
    if (status) {
      where.push('status = ?');
      params.push(status);
    }

    const rows = db
      .prepare(
        `SELECT id, report_number, title, category, latitude, longitude, address, status, priority_level, priority_score, ai_analysis_status, image_url, is_demo, created_at
         FROM drainage_reports
         WHERE ${where.join(' AND ')}
         ORDER BY priority_score DESC, created_at DESC
         LIMIT 500`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const isPrivileged = req.user?.role === 'admin' || req.user?.role === 'staff';
    const markers = rows.map((r) => ({
      id: String(r.id),
      report_number: String(r.report_number),
      title: String(r.title),
      category: String(r.category),
      // Slight coordinate rounding (~11m) for public non-privileged map requests to protect citizen privacy
      latitude: isPrivileged ? Number(r.latitude) : Number(Number(r.latitude).toFixed(4)),
      longitude: isPrivileged ? Number(r.longitude) : Number(Number(r.longitude).toFixed(4)),
      address: String(r.address),
      status: String(r.status),
      priority_level: String(r.priority_level),
      priority_score: Number(r.priority_score),
      ai_analysis_status: String(r.ai_analysis_status),
      image_url: isPrivileged || Boolean(r.is_demo) ? (r.image_url ? String(r.image_url) : null) : null,
      is_demo: Boolean(r.is_demo),
      created_at: String(r.created_at),
    }));

    res.json({ reports: markers, is_demo_mode: Boolean(modeDemo) });
  });

  // DBSCAN Hotspot Detection
  router.get('/map/hotspots', optionalAuth, (req: AuthenticatedRequest, res) => {
    const modeDemo = req.query.mode === 'demo' || req.user?.is_demo ? 1 : 0;
    const rows = db
      .prepare(
        `SELECT id, latitude, longitude, priority_score, status, address
         FROM drainage_reports
         WHERE is_demo = ? AND status != 'rejected'`
      )
      .all(modeDemo) as Array<{
      id: string;
      latitude: number;
      longitude: number;
      priority_score: number;
      status: string;
      address: string;
    }>;

    const hotspots = detectDbscanHotspots(rows, 500, 2);
    res.json({ hotspots, is_demo_mode: Boolean(modeDemo) });
  });

  // Weather Risk Context (Open-Meteo)
  router.get('/weather/risk-context', optionalAuth, async (req: AuthenticatedRequest, res) => {
    const lat = Number(req.query.lat ?? 12.9716);
    const lng = Number(req.query.lng ?? 77.6412);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
      return;
    }
    const modeDemo = req.query.mode === 'demo' || Boolean(req.user?.is_demo);
    const context = await getWeatherRiskContext({ db, latitude: lat, longitude: lng, isDemo: modeDemo });
    res.json({ weather: context });
  });

  // Staff directory for assignment
  router.get('/staff', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const modeDemo = req.user?.is_demo || req.query.mode === 'demo' ? 1 : 0;
    const rows = db
      .prepare(
        `SELECT p.id, p.full_name, p.email, p.area,
          (SELECT COUNT(*) FROM report_assignments ra WHERE ra.staff_id = p.id AND ra.assignment_status IN ('assigned', 'accepted', 'in_progress')) as active_tasks
         FROM profiles p
         WHERE p.role = 'staff' AND p.is_demo = ?
         ORDER BY active_tasks ASC, p.full_name ASC`
      )
      .all(modeDemo);
    res.json({ staff: rows });
  });

  // Assign maintenance staff to report
  router.post('/assignments', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const { report_id, staff_id, notes } = req.body as {
      report_id?: string;
      staff_id?: string;
      notes?: string;
    };
    if (!report_id || !staff_id) {
      res.status(400).json({ error: 'report_id and staff_id are required.' });
      return;
    }

    const report = db.prepare('SELECT * FROM drainage_reports WHERE id = ?').get(report_id) as
      | Record<string, unknown>
      | undefined;
    const staff = db.prepare("SELECT * FROM profiles WHERE id = ? AND role = 'staff'").get(staff_id) as
      | Record<string, unknown>
      | undefined;

    if (!report || !staff) {
      res.status(404).json({ error: 'Report or maintenance staff member not found.' });
      return;
    }
    if (Boolean(report.is_demo) !== Boolean(staff.is_demo) || Boolean(report.is_demo) !== Boolean(req.user?.is_demo)) {
      res.status(403).json({ error: 'Assignments must match the active mode (Live vs Demo).' });
      return;
    }

    const now = new Date().toISOString();
    const assignmentId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO report_assignments (id, report_id, staff_id, assigned_by, assignment_status, notes, assigned_at)
       VALUES (?, ?, ?, ?, 'assigned', ?, ?)`
    ).run(assignmentId, report_id, staff_id, req.user!.sub, notes?.trim() || null, now);

    const oldStatus = String(report.status);
    db.prepare("UPDATE drainage_reports SET status = 'assigned', updated_at = ? WHERE id = ?").run(now, report_id);
    db.prepare(
      `INSERT INTO status_history (id, report_id, changed_by, old_status, new_status, comment, created_at)
       VALUES (?, ?, ?, ?, 'assigned', ?, ?)`
    ).run(
      crypto.randomUUID(),
      report_id,
      req.user!.sub,
      oldStatus,
      `Assigned to ${String(staff.full_name)}. ${notes?.trim() || ''}`.trim(),
      now
    );

    db.prepare(
      `INSERT INTO notifications (id, user_id, report_id, title, message, notification_type, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, 'assignment', 0, ?)`
    ).run(
      crypto.randomUUID(),
      staff_id,
      report_id,
      `New Task Assigned: ${String(report.report_number)}`,
      `${String(report.title)} (${String(report.address)})`,
      now
    );

    db.prepare(
      `INSERT INTO notifications (id, user_id, report_id, title, message, notification_type, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, 'assignment', 0, ?)`
    ).run(
      crypto.randomUUID(),
      String(report.user_id),
      report_id,
      `Crew Assigned to ${String(report.report_number)}`,
      `Maintenance staff ${String(staff.full_name)} has been dispatched for field inspection.`,
      now
    );

    broadcastEvent(
      'assignment:updated',
      { report_id, staff_id, assignment_id: assignmentId },
      { demoOnly: Boolean(report.is_demo) }
    );

    res.status(201).json({ id: assignmentId, status: 'assigned' });
  });

  // Get assigned maintenance tasks
  router.get('/assignments', requireAuth, requireRole('staff', 'admin'), (req: AuthenticatedRequest, res) => {
    const modeDemo = req.user?.is_demo ? 1 : 0;
    const sql =
      req.user!.role === 'staff'
        ? `SELECT ra.*, dr.report_number, dr.title, dr.description, dr.category, dr.latitude, dr.longitude, dr.address, dr.image_url, dr.status as report_status, dr.priority_level, dr.priority_score, dr.created_at as report_created_at, p.full_name as staff_name
           FROM report_assignments ra
           JOIN drainage_reports dr ON dr.id = ra.report_id
           JOIN profiles p ON p.id = ra.staff_id
           WHERE ra.staff_id = ? AND dr.is_demo = ?
           ORDER BY dr.priority_score DESC, ra.assigned_at DESC`
        : `SELECT ra.*, dr.report_number, dr.title, dr.description, dr.category, dr.latitude, dr.longitude, dr.address, dr.image_url, dr.status as report_status, dr.priority_level, dr.priority_score, dr.created_at as report_created_at, p.full_name as staff_name
           FROM report_assignments ra
           JOIN drainage_reports dr ON dr.id = ra.report_id
           JOIN profiles p ON p.id = ra.staff_id
           WHERE dr.is_demo = ?
           ORDER BY dr.priority_score DESC, ra.assigned_at DESC`;

    const rows = req.user!.role === 'staff' ? db.prepare(sql).all(req.user!.sub, modeDemo) : db.prepare(sql).all(modeDemo);
    res.json({ assignments: rows });
  });

  // Maintenance upload inspection/completion evidence
  router.post(
    '/maintenance/evidence',
    requireAuth,
    requireRole('staff', 'admin'),
    upload.single('file'),
    async (req: AuthenticatedRequest, res) => {
      const { report_id, evidence_type, description } = req.body as {
        report_id?: string;
        evidence_type?: 'inspection' | 'completion';
        description?: string;
      };
      if (!report_id) {
        res.status(400).json({ error: 'report_id is required.' });
        return;
      }

      const report = db.prepare('SELECT * FROM drainage_reports WHERE id = ?').get(report_id) as
        | Record<string, unknown>
        | undefined;
      if (!report) {
        res.status(404).json({ error: 'Report not found.' });
        return;
      }

      if (req.user!.role === 'staff') {
        const assigned = db
          .prepare('SELECT id FROM report_assignments WHERE report_id = ? AND staff_id = ?')
          .get(report_id, req.user!.sub);
        if (!assigned) {
          res.status(403).json({ error: 'You are not assigned to this report.' });
          return;
        }
      }

      const file = req.file;
      if (!file || !ALLOWED_MIME_TYPES.has(file.mimetype) || !validateImageMagicBytes(file.buffer, file.mimetype)) {
        res.status(400).json({ error: 'A valid JPEG, PNG, or WebP evidence photograph is required.' });
        return;
      }

      const ext = file.mimetype === 'image/png' ? 'png' : file.mimetype === 'image/webp' ? 'webp' : 'jpg';
      const filename = `${crypto.randomUUID()}.${ext}`;
      const safePath = resolveSafeStoragePath('resolution-evidence', filename);
      if (!safePath) {
        res.status(400).json({ error: 'Invalid file destination.' });
        return;
      }
      fs.writeFileSync(safePath, file.buffer);
      const imageUrl = signStorageUrl('resolution-evidence', filename);

      let aiComparison: string | null = null;
      if (evidence_type === 'completion' && report.image_url) {
        aiComparison = await compareBeforeAfterImagesWithGemini({
          beforeUrl: String(report.image_url),
          afterBuffer: file.buffer,
          afterMime: file.mimetype,
        });
      }

      const now = new Date().toISOString();
      const evId = crypto.randomUUID();
      const cleanType = evidence_type === 'inspection' ? 'inspection' : 'completion';

      db.prepare(
        `INSERT INTO report_evidence (id, report_id, uploaded_by, evidence_type, image_url, description, ai_comparison, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(evId, report_id, req.user!.sub, cleanType, imageUrl, description?.trim() || null, aiComparison, now);

      res.status(201).json({
        evidence: {
          id: evId,
          report_id,
          evidence_type: cleanType,
          image_url: imageUrl,
          description: description?.trim() || null,
          ai_comparison: aiComparison,
          created_at: now,
        },
      });
    }
  );

  // Maintenance task status update (requires completion photo to mark resolved!)
  router.patch('/maintenance/status', requireAuth, requireRole('staff', 'admin'), (req: AuthenticatedRequest, res) => {
    const { report_id, status, notes } = req.body as {
      report_id?: string;
      status?: 'in_progress' | 'resolved';
      notes?: string;
    };
    if (!report_id || !status || !['in_progress', 'resolved'].includes(status)) {
      res.status(400).json({ error: 'Valid report_id and maintenance status (in_progress or resolved) required.' });
      return;
    }

    const report = db.prepare('SELECT * FROM drainage_reports WHERE id = ?').get(report_id) as
      | Record<string, unknown>
      | undefined;
    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }

    if (req.user!.role === 'staff') {
      const assigned = db
        .prepare('SELECT id FROM report_assignments WHERE report_id = ? AND staff_id = ?')
        .get(report_id, req.user!.sub);
      if (!assigned) {
        res.status(403).json({ error: 'Only assigned maintenance staff may update this task.' });
        return;
      }
    }

    if (status === 'resolved') {
      const completionPhoto = db
        .prepare("SELECT id FROM report_evidence WHERE report_id = ? AND evidence_type = 'completion'")
        .get(report_id);
      if (!completionPhoto) {
        res.status(400).json({
          error: 'A completion verification photograph is required before marking a drainage issue as resolved.',
        });
        return;
      }
    }

    const now = new Date().toISOString();
    const oldStatus = String(report.status);
    const resolvedAt = status === 'resolved' ? now : null;

    db.prepare('UPDATE drainage_reports SET status = ?, updated_at = ?, resolved_at = COALESCE(?, resolved_at) WHERE id = ?').run(
      status,
      now,
      resolvedAt,
      report_id
    );

    db.prepare(
      `UPDATE report_assignments SET assignment_status = ?, completed_at = COALESCE(?, completed_at) WHERE report_id = ?`
    ).run(status === 'resolved' ? 'completed' : 'in_progress', resolvedAt, report_id);

    db.prepare(
      `INSERT INTO status_history (id, report_id, changed_by, old_status, new_status, comment, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      report_id,
      req.user!.sub,
      oldStatus,
      status,
      notes?.trim() || (status === 'resolved' ? 'Field resolution completed with photo verification.' : 'Field crew started work.'),
      now
    );

    db.prepare(
      `INSERT INTO notifications (id, user_id, report_id, title, message, notification_type, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, 'resolution', 0, ?)`
    ).run(
      crypto.randomUUID(),
      String(report.user_id),
      report_id,
      status === 'resolved' ? `Issue Resolved: ${String(report.report_number)}` : `Work In Progress: ${String(report.report_number)}`,
      status === 'resolved'
        ? 'Maintenance completed and completion photo uploaded for verification.'
        : 'Field crew has begun inspecting and clearing this site.',
      now
    );

    broadcastEvent(
      'report:updated',
      { id: report_id, status },
      { demoOnly: Boolean(report.is_demo) }
    );

    res.json({ ok: true, status });
  });

  // Analytics Overview
  router.get('/analytics/overview', optionalAuth, (req: AuthenticatedRequest, res) => {
    const modeDemo = req.query.mode === 'demo' || req.user?.is_demo ? 1 : 0;

    const stats = db
      .prepare(
        `SELECT
          COUNT(*) as total_reports,
          SUM(CASE WHEN status NOT IN ('resolved', 'rejected') THEN 1 ELSE 0 END) as open_reports,
          SUM(CASE WHEN priority_level IN ('high', 'critical') AND status NOT IN ('resolved', 'rejected') THEN 1 ELSE 0 END) as high_priority_open,
          SUM(CASE WHEN status = 'assigned' OR status = 'in_progress' THEN 1 ELSE 0 END) as assigned_or_active,
          SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END) as resolved_reports,
          AVG(CASE WHEN resolved_at IS NOT NULL THEN (julianday(resolved_at) - julianday(created_at)) * 24 END) as avg_resolution_hours
         FROM drainage_reports
         WHERE is_demo = ?`
      )
      .get(modeDemo) as Record<string, number | null>;

    const categories = db
      .prepare(
        `SELECT category, COUNT(*) as count
         FROM drainage_reports WHERE is_demo = ?
         GROUP BY category ORDER BY count DESC`
      )
      .all(modeDemo);

    const trends = db
      .prepare(
        `SELECT substr(created_at, 1, 10) as date,
          COUNT(*) as submitted,
          SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END) as resolved
         FROM drainage_reports
         WHERE is_demo = ?
         GROUP BY substr(created_at, 1, 10)
         ORDER BY date ASC
         LIMIT 30`
      )
      .all(modeDemo);

    const areaDistribution = db
      .prepare(
        `SELECT address, COUNT(*) as count, AVG(priority_score) as avg_priority
         FROM drainage_reports WHERE is_demo = ?
         GROUP BY address ORDER BY count DESC LIMIT 8`
      )
      .all(modeDemo);

    const staffWorkload = db
      .prepare(
        `SELECT p.id, p.full_name,
          COUNT(CASE WHEN ra.assignment_status IN ('assigned', 'in_progress') THEN 1 END) as active_count,
          COUNT(CASE WHEN ra.assignment_status = 'completed' THEN 1 END) as completed_count
         FROM profiles p
         LEFT JOIN report_assignments ra ON ra.staff_id = p.id
         WHERE p.role = 'staff' AND p.is_demo = ?
         GROUP BY p.id`
      )
      .all(modeDemo);

    res.json({
      is_demo_mode: Boolean(modeDemo),
      overview: {
        total_reports: Number(stats.total_reports ?? 0),
        open_reports: Number(stats.open_reports ?? 0),
        high_priority_open: Number(stats.high_priority_open ?? 0),
        assigned_or_active: Number(stats.assigned_or_active ?? 0),
        resolved_reports: Number(stats.resolved_reports ?? 0),
        avg_resolution_hours: stats.avg_resolution_hours ? Number(stats.avg_resolution_hours.toFixed(1)) : 0,
      },
      categories,
      trends,
      areaDistribution,
      staffWorkload,
    });
  });

  // Intelligent Maintenance Recommendations (requires admin approval, never auto-assigns)
  router.get('/analytics/recommendations', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const modeDemo = req.user?.is_demo || req.query.mode === 'demo' ? 1 : 0;
    const openUnassigned = db
      .prepare(
        `SELECT dr.id, dr.report_number, dr.title, dr.address, dr.priority_level, dr.priority_score, dr.created_at, dr.category,
          (SELECT COUNT(*) FROM related_reports rr WHERE rr.report_id = dr.id) as related_count
         FROM drainage_reports dr
         WHERE dr.is_demo = ? AND dr.status IN ('submitted', 'under_review', 'approved', 'ai_analysis_pending')
         ORDER BY dr.priority_score DESC, dr.created_at ASC
         LIMIT 6`
      )
      .all(modeDemo) as Array<Record<string, unknown>>;

    const availableStaff = db
      .prepare(
        `SELECT p.id, p.full_name, p.area,
          (SELECT COUNT(*) FROM report_assignments ra WHERE ra.staff_id = p.id AND ra.assignment_status IN ('assigned', 'in_progress')) as active_tasks
         FROM profiles p
         WHERE p.role = 'staff' AND p.is_demo = ?
         ORDER BY active_tasks ASC LIMIT 5`
      )
      .all(modeDemo) as Array<Record<string, unknown>>;

    const recommendations = openUnassigned.map((rep, idx) => {
      const suggestedStaff = availableStaff[idx % Math.max(1, availableStaff.length)] || null;
      return {
        report_id: String(rep.id),
        report_number: String(rep.report_number),
        title: String(rep.title),
        address: String(rep.address),
        priority_level: String(rep.priority_level),
        priority_score: Number(rep.priority_score),
        related_count: Number(rep.related_count ?? 0),
        suggested_staff_id: suggestedStaff ? String(suggestedStaff.id) : null,
        suggested_staff_name: suggestedStaff ? String(suggestedStaff.full_name) : null,
        rationale: `Priority ${rep.priority_score}/100 with ${rep.related_count} linked report(s); recommended for ${
          suggestedStaff ? `${String(suggestedStaff.full_name)} (${suggestedStaff.active_tasks} active tasks)` : 'next available crew'
        }. Requires administrator approval.`,
      };
    });

    res.json({ recommendations });
  });

  // Community Leaderboard (respects privacy show_on_leaderboard!)
  router.get('/analytics/leaderboard', optionalAuth, (req: AuthenticatedRequest, res) => {
    const modeDemo = req.query.mode === 'demo' || req.user?.is_demo ? 1 : 0;
    const rows = db
      .prepare(
        `SELECT p.id,
          CASE WHEN p.show_on_leaderboard = 1 THEN p.full_name ELSE 'Community Member (Private)' END as display_name,
          p.area,
          p.points,
          (SELECT COUNT(*) FROM drainage_reports dr WHERE dr.user_id = p.id AND dr.is_demo = ?) as reports_count
         FROM profiles p
         WHERE p.role = 'citizen' AND p.is_demo = ? AND p.points > 0
         ORDER BY p.points DESC
         LIMIT 10`
      )
      .all(modeDemo, modeDemo);
    res.json({ leaderboard: rows });
  });

  // Notifications
  router.get('/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
      .all(req.user!.sub) as Array<Record<string, unknown>>;
    res.json({
      notifications: rows.map((n) => ({
        ...n,
        is_read: Boolean(n.is_read),
      })),
    });
  });

  router.patch('/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.sub);
    res.json({ ok: true });
  });

  router.patch('/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.sub);
    res.json({ ok: true });
  });

  // Admin System Settings (Priority Weights)
  router.get('/admin/settings', requireAuth, requireRole('admin'), (_req, res) => {
    const weights = getPriorityWeights(db);
    const logs = db
      .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 25')
      .all();
    res.json({ priority_weights: weights, audit_logs: logs });
  });

  router.patch('/admin/settings', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    if (req.user?.is_demo) {
      res.status(403).json({ error: 'System configuration cannot be overwritten in Demo Evaluation mode.' });
      return;
    }
    const { severity_weight, repeated_weight, delay_weight, rainfall_weight } = req.body as Record<string, number>;
    const weights = {
      severity_weight: Math.max(0.05, Math.min(0.8, Number(severity_weight ?? 0.35))),
      repeated_weight: Math.max(0.05, Math.min(0.8, Number(repeated_weight ?? 0.25))),
      delay_weight: Math.max(0.05, Math.min(0.8, Number(delay_weight ?? 0.20))),
      rainfall_weight: Math.max(0.05, Math.min(0.8, Number(rainfall_weight ?? 0.20))),
    };
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO system_settings (id, setting_key, setting_value, updated_at)
       VALUES (?, 'priority_weights', ?, ?)
       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = excluded.updated_at`
    ).run(crypto.randomUUID(), JSON.stringify(weights), now);

    db.prepare(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details, ip_address, created_at)
       VALUES (?, ?, 'settings_updated', 'system_settings', 'priority_weights', ?, ?, ?)`
    ).run(crypto.randomUUID(), req.user!.sub, JSON.stringify(weights), req.ip || null, now);

    res.json({ priority_weights: weights });
  });

  return router;
}
