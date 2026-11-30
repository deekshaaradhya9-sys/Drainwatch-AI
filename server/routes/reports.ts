import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import type { DatabaseSync } from 'node:sqlite';
import { ALLOWED_BUCKETS, ALLOWED_MIME_TYPES, MAX_UPLOAD_BYTES, type StorageBucket } from '../config.ts';
import {
  optionalAuth,
  requireAuth,
  requireRole,
  resolveSafeStoragePath,
  signStorageUrl,
  validateImageMagicBytes,
  verifyStorageSignature,
  type AuthenticatedRequest,
} from '../security.ts';
import {
  analyzeDrainageImageWithGemini,
  loadImageBufferForAnalysis,
  runReportAssistant,
} from '../services/ai.ts';
import { findAndLinkRelatedReports } from '../services/duplicates.ts';
import { calculatePriorityScore } from '../services/priority.ts';
import { getWeatherRiskContext } from '../services/weather.ts';
import { broadcastEvent } from '../ws.ts';
import type {
  AIAnalysisRecord,
  DrainageReport,
  ReportCategory,
  ReportStatus,
} from '../../src/types/drainwatch.ts';

const VALID_CATEGORIES = new Set<ReportCategory>([
  'garbage_accumulation',
  'drainage_overflow',
  'waterlogging',
  'surface_blockage',
  'damaged_infrastructure',
  'plastic_waste',
  'other',
]);

const VALID_STATUSES = new Set<ReportStatus>([
  'submitted',
  'ai_analysis_pending',
  'under_review',
  'approved',
  'assigned',
  'in_progress',
  'resolved',
  'rejected',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

function hydrateReportRow(db: DatabaseSync, row: Record<string, unknown>, includePrivateDetails: boolean): DrainageReport {
  const reportId = String(row.id);

  const aiRow = db
    .prepare('SELECT * FROM ai_analyses WHERE report_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(reportId) as Record<string, unknown> | undefined;

  const aiAnalysis: AIAnalysisRecord | null = aiRow
    ? {
        id: String(aiRow.id),
        report_id: reportId,
        is_relevant: Boolean(aiRow.is_relevant),
        detected_category: String(aiRow.detected_category),
        confidence_score: Number(aiRow.confidence_score),
        severity: aiRow.severity as AIAnalysisRecord['severity'],
        explanation: String(aiRow.explanation),
        visual_indicators: JSON.parse(String(aiRow.visual_indicators || '[]')) as string[],
        recommended_action: String(aiRow.recommended_action),
        model_name: String(aiRow.model_name),
        error_message: aiRow.error_message ? String(aiRow.error_message) : null,
        created_at: String(aiRow.created_at),
      }
    : null;

  const assignments = db
    .prepare(
      `SELECT ra.*, p.full_name as staff_name
       FROM report_assignments ra
       LEFT JOIN profiles p ON p.id = ra.staff_id
       WHERE ra.report_id = ?
       ORDER BY ra.assigned_at DESC`
    )
    .all(reportId) as Array<Record<string, unknown>>;

  const history = db
    .prepare(
      `SELECT sh.*, p.full_name as changed_by_name, p.role as changed_by_role
       FROM status_history sh
       LEFT JOIN profiles p ON p.id = sh.changed_by
       WHERE sh.report_id = ?
       ORDER BY sh.created_at ASC`
    )
    .all(reportId) as Array<Record<string, unknown>>;

  const evidence = db
    .prepare(
      `SELECT re.*, p.full_name as uploaded_by_name
       FROM report_evidence re
       LEFT JOIN profiles p ON p.id = re.uploaded_by
       WHERE re.report_id = ?
       ORDER BY re.created_at ASC`
    )
    .all(reportId) as Array<Record<string, unknown>>;

  const related = db
    .prepare(
      `SELECT rr.*, dr.report_number as related_report_number, dr.title as related_title, dr.status as related_status
       FROM related_reports rr
       LEFT JOIN drainage_reports dr ON dr.id = rr.related_report_id
       WHERE rr.report_id = ?
       ORDER BY rr.similarity_score DESC`
    )
    .all(reportId) as Array<Record<string, unknown>>;

  const confirmRow = db
    .prepare('SELECT COUNT(*) as cnt FROM report_confirmations WHERE report_id = ?')
    .get(reportId) as { cnt: number };

  let priorityBreakdown = null;
  try {
    priorityBreakdown = row.priority_breakdown ? JSON.parse(String(row.priority_breakdown)) : null;
  } catch {
    priorityBreakdown = null;
  }

  return {
    id: reportId,
    report_number: String(row.report_number),
    user_id: includePrivateDetails ? String(row.user_id) : 'protected',
    reporter_name: includePrivateDetails && row.reporter_name ? String(row.reporter_name) : undefined,
    reporter_email: includePrivateDetails && row.reporter_email ? String(row.reporter_email) : undefined,
    title: String(row.title),
    description: String(row.description),
    category: row.category as ReportCategory,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    address: String(row.address),
    image_url: row.image_url ? String(row.image_url) : null,
    additional_images: JSON.parse(String(row.additional_images || '[]')) as string[],
    status: row.status as ReportStatus,
    priority_level: row.priority_level as DrainageReport['priority_level'],
    priority_score: Number(row.priority_score),
    priority_breakdown: priorityBreakdown,
    ai_analysis_status: row.ai_analysis_status as DrainageReport['ai_analysis_status'],
    is_demo: Boolean(row.is_demo),
    confirmations_count: confirmRow.cnt,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    resolved_at: row.resolved_at ? String(row.resolved_at) : null,
    ai_analysis: aiAnalysis,
    assignments: assignments.map((a) => ({
      id: String(a.id),
      report_id: reportId,
      staff_id: String(a.staff_id),
      staff_name: a.staff_name ? String(a.staff_name) : undefined,
      assigned_by: String(a.assigned_by),
      assignment_status: String(a.assignment_status),
      notes: a.notes ? String(a.notes) : null,
      assigned_at: String(a.assigned_at),
      completed_at: a.completed_at ? String(a.completed_at) : null,
    })),
    status_history: history.map((h) => ({
      id: String(h.id),
      report_id: reportId,
      changed_by: includePrivateDetails ? String(h.changed_by) : 'staff',
      changed_by_name: includePrivateDetails && h.changed_by_name ? String(h.changed_by_name) : 'Operations Team',
      changed_by_role: h.changed_by_role ? String(h.changed_by_role) : undefined,
      old_status: h.old_status ? String(h.old_status) : null,
      new_status: String(h.new_status),
      comment: h.comment ? String(h.comment) : null,
      created_at: String(h.created_at),
    })),
    evidence: evidence.map((e) => ({
      id: String(e.id),
      report_id: reportId,
      uploaded_by: includePrivateDetails ? String(e.uploaded_by) : 'staff',
      uploaded_by_name: includePrivateDetails && e.uploaded_by_name ? String(e.uploaded_by_name) : 'Field Crew',
      evidence_type: e.evidence_type as 'initial' | 'inspection' | 'completion',
      image_url: String(e.image_url),
      description: e.description ? String(e.description) : null,
      ai_comparison: e.ai_comparison ? String(e.ai_comparison) : null,
      created_at: String(e.created_at),
    })),
    related_reports: related.map((rr) => ({
      id: String(rr.id),
      report_id: reportId,
      related_report_id: String(rr.related_report_id),
      related_report_number: rr.related_report_number ? String(rr.related_report_number) : undefined,
      related_title: rr.related_title ? String(rr.related_title) : undefined,
      related_status: rr.related_status ? String(rr.related_status) : undefined,
      similarity_score: Number(rr.similarity_score),
      distance_meters: Number(rr.distance_meters),
      relationship_type: rr.relationship_type as 'possible_duplicate' | 'nearby_cluster' | 'confirmed_linked',
      created_at: String(rr.created_at),
    })),
  };
}

export async function runAndPersistReportAnalysis(params: {
  db: DatabaseSync;
  reportId: string;
}): Promise<{ ok: boolean; error?: string }> {
  const report = params.db.prepare('SELECT * FROM drainage_reports WHERE id = ?').get(params.reportId) as
    | Record<string, unknown>
    | undefined;
  if (!report || !report.image_url) {
    return { ok: false, error: 'Report or uploaded image not found.' };
  }

  const loaded = loadImageBufferForAnalysis(String(report.image_url));
  if (!loaded) {
    return { ok: false, error: 'Stored image could not be accessed for analysis.' };
  }

  params.db.prepare("UPDATE drainage_reports SET ai_analysis_status = 'processing' WHERE id = ?").run(params.reportId);

  const aiOutcome = await analyzeDrainageImageWithGemini({
    imageBuffer: loaded.buffer,
    mimeType: loaded.mimeType,
    userTitle: String(report.title),
    userDescription: String(report.description),
  });

  const now = new Date().toISOString();

  if (!aiOutcome.ok || !aiOutcome.result) {
    params.db
      .prepare(
        `INSERT INTO ai_analyses (id, report_id, is_relevant, detected_category, confidence_score, severity, explanation, visual_indicators, recommended_action, model_name, error_message, created_at)
         VALUES (?, ?, 1, ?, 0, 'medium', ?, '[]', 'Retry AI analysis or arrange manual review.', ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        params.reportId,
        String(report.category),
        aiOutcome.error || 'AI service temporarily unavailable.',
        aiOutcome.modelName,
        aiOutcome.error || 'AI request failed',
        now
      );

    params.db
      .prepare("UPDATE drainage_reports SET ai_analysis_status = 'failed', updated_at = ? WHERE id = ?")
      .run(now, params.reportId);

    return { ok: false, error: aiOutcome.error };
  }

  const res = aiOutcome.result;
  const analysisStatus = !res.is_relevant || res.confidence_score < 0.45 ? 'uncertain' : 'completed';

  params.db
    .prepare(
      `INSERT INTO ai_analyses (id, report_id, is_relevant, detected_category, confidence_score, severity, explanation, visual_indicators, recommended_action, model_name, error_message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
    )
    .run(
      crypto.randomUUID(),
      params.reportId,
      res.is_relevant ? 1 : 0,
      res.detected_category,
      res.confidence_score,
      res.severity,
      res.explanation,
      JSON.stringify(res.visual_indicators),
      res.recommended_action,
      aiOutcome.modelName,
      now
    );

  // Recalculate intelligent priority score using weather + duplicates + AI severity
  const relatedCountRow = params.db
    .prepare('SELECT COUNT(*) as cnt FROM related_reports WHERE report_id = ?')
    .get(params.reportId) as { cnt: number };

  const weather = await getWeatherRiskContext({
    db: params.db,
    latitude: Number(report.latitude),
    longitude: Number(report.longitude),
    isDemo: Boolean(report.is_demo),
  });

  const priority = calculatePriorityScore({
    db: params.db,
    severity: res.severity,
    relatedCount: relatedCountRow.cnt,
    createdAtIso: String(report.created_at),
    rainfallMm: weather.current_rainfall_mm,
    forecastRain24hMm: weather.forecast_24h_rain_mm,
  });

  const nextReportStatus = report.status === 'ai_analysis_pending' ? 'under_review' : String(report.status);

  params.db
    .prepare(
      `UPDATE drainage_reports
       SET ai_analysis_status = ?, status = ?, priority_level = ?, priority_score = ?, priority_breakdown = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(
      analysisStatus,
      nextReportStatus,
      priority.level,
      priority.score,
      JSON.stringify(priority.breakdown),
      now,
      params.reportId
    );

  broadcastEvent(
    'analysis:completed',
    {
      report_id: params.reportId,
      ai_analysis_status: analysisStatus,
      priority_score: priority.score,
      priority_level: priority.level,
    },
    { demoOnly: Boolean(report.is_demo) }
  );

  return { ok: true };
}

export function createReportsRouter(db: DatabaseSync): express.Router {
  const router = express.Router();

  const aiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'AI analysis rate limit exceeded. Please wait before retrying.' },
  });

  // Secure image upload to confined storage bucket + HMAC signed URL
  router.post('/storage/upload', requireAuth, upload.single('file'), (req: AuthenticatedRequest, res) => {
    const bucket = String(req.body.bucket || 'drainage-reports') as StorageBucket;
    if (!ALLOWED_BUCKETS.includes(bucket)) {
      res.status(400).json({ error: 'Invalid storage bucket.' });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No image file provided.' });
      return;
    }
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      res.status(400).json({ error: 'Only JPEG, PNG, and WebP images are permitted.' });
      return;
    }
    if (!validateImageMagicBytes(file.buffer, file.mimetype)) {
      res.status(400).json({ error: 'Uploaded file signature does not match declared image format.' });
      return;
    }

    const ext = file.mimetype === 'image/png' ? 'png' : file.mimetype === 'image/webp' ? 'webp' : 'jpg';
    const filename = `${crypto.randomUUID()}.${ext}`;
    const safePath = resolveSafeStoragePath(bucket, filename);
    if (!safePath) {
      res.status(400).json({ error: 'Invalid file destination.' });
      return;
    }

    fs.writeFileSync(safePath, file.buffer);
    const signedUrl = signStorageUrl(bucket, filename);

    res.status(201).json({
      bucket,
      filename,
      url: signedUrl,
      size: file.size,
      mimetype: file.mimetype,
    });
  });

  // Serve signed private storage files
  router.get('/storage/:bucket/:filename', optionalAuth, (req: AuthenticatedRequest, res) => {
    const { bucket, filename } = req.params;
    const exp = String(req.query.exp || '');
    const sig = String(req.query.sig || '');

    const hasValidSig = verifyStorageSignature(bucket, filename, exp, sig);
    if (!hasValidSig && !req.user) {
      res.status(403).json({ error: 'Signed URL expired or unauthorized.' });
      return;
    }

    const safePath = resolveSafeStoragePath(bucket, filename);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    const ext = path.extname(safePath).toLowerCase();
    const contentType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(safePath);
  });

  // Pre-submit duplicate check
  router.post('/reports/check-duplicates', requireAuth, (req: AuthenticatedRequest, res) => {
    const { latitude, longitude, category, title, description } = req.body as {
      latitude?: number;
      longitude?: number;
      category?: string;
      title?: string;
      description?: string;
    };

    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.status(400).json({ error: 'Valid coordinates are required.' });
      return;
    }

    const candidates = findAndLinkRelatedReports({
      db,
      reportId: 'pre-check',
      latitude: lat,
      longitude: lng,
      category: String(category || 'other'),
      title: String(title || ''),
      description: String(description || ''),
      isDemo: Boolean(req.user?.is_demo),
      linkInDb: false,
    });

    res.json({ candidates });
  });

  // Create drainage report
  router.post('/reports', requireAuth, async (req: AuthenticatedRequest, res) => {
    const {
      title,
      description,
      category,
      latitude,
      longitude,
      address,
      image_url,
      additional_images,
    } = req.body as {
      title?: string;
      description?: string;
      category?: ReportCategory;
      latitude?: number;
      longitude?: number;
      address?: string;
      image_url?: string;
      additional_images?: string[];
    };

    const cleanTitle = String(title || '').trim();
    const cleanDesc = String(description || '').trim();
    const cleanAddr = String(address || '').trim();
    const lat = Number(latitude);
    const lng = Number(longitude);

    if (cleanTitle.length < 4 || cleanDesc.length < 8 || !cleanAddr) {
      res.status(400).json({ error: 'Please provide a descriptive title, description, and address.' });
      return;
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      res.status(400).json({ error: 'Valid geographical latitude and longitude are required.' });
      return;
    }

    const cleanCat: ReportCategory = VALID_CATEGORIES.has(category as ReportCategory)
      ? (category as ReportCategory)
      : 'other';

    const reportId = crypto.randomUUID();
    const isDemo = Boolean(req.user?.is_demo);
    const prefix = isDemo ? 'DW-DEMO' : 'DW';
    const reportNumber = `${prefix}-${Math.floor(100000 + Math.random() * 900000)}`;
    const now = new Date().toISOString();

    const candidates = findAndLinkRelatedReports({
      db,
      reportId,
      latitude: lat,
      longitude: lng,
      category: cleanCat,
      title: cleanTitle,
      description: cleanDesc,
      isDemo,
      linkInDb: false,
    });

    const weather = await getWeatherRiskContext({ db, latitude: lat, longitude: lng, isDemo });
    const initialPriority = calculatePriorityScore({
      db,
      severity: 'medium',
      relatedCount: candidates.length,
      createdAtIso: now,
      rainfallMm: weather.current_rainfall_mm,
      forecastRain24hMm: weather.forecast_24h_rain_mm,
    });

    const cleanImageUrl = image_url ? String(image_url) : null;
    const cleanExtra = Array.isArray(additional_images) ? additional_images.slice(0, 4).map(String) : [];

    db.prepare(
      `INSERT INTO drainage_reports (
        id, report_number, user_id, title, description, category, latitude, longitude, address,
        image_url, additional_images, status, priority_level, priority_score, priority_breakdown,
        ai_analysis_status, is_demo, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      reportId,
      reportNumber,
      req.user!.sub,
      cleanTitle,
      cleanDesc,
      cleanCat,
      lat,
      lng,
      cleanAddr,
      cleanImageUrl,
      JSON.stringify(cleanExtra),
      cleanImageUrl ? 'ai_analysis_pending' : 'submitted',
      initialPriority.level,
      initialPriority.score,
      JSON.stringify(initialPriority.breakdown),
      cleanImageUrl ? 'pending' : 'uncertain',
      isDemo ? 1 : 0,
      now,
      now
    );

    // Now link duplicate relationships in DB
    findAndLinkRelatedReports({
      db,
      reportId,
      latitude: lat,
      longitude: lng,
      category: cleanCat,
      title: cleanTitle,
      description: cleanDesc,
      isDemo,
      linkInDb: true,
    });

    db.prepare(
      `INSERT INTO status_history (id, report_id, changed_by, old_status, new_status, comment, created_at)
       VALUES (?, ?, ?, NULL, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      reportId,
      req.user!.sub,
      cleanImageUrl ? 'ai_analysis_pending' : 'submitted',
      'Report submitted via DrainWatch AI portal.',
      now
    );

    if (cleanImageUrl) {
      db.prepare(
        `INSERT INTO report_evidence (id, report_id, uploaded_by, evidence_type, image_url, description, created_at)
         VALUES (?, ?, ?, 'initial', ?, 'Citizen initial field photograph', ?)`
      ).run(crypto.randomUUID(), reportId, req.user!.sub, cleanImageUrl, now);
    }

    // Community points (do not reward likely unnecessary duplicate)
    const isLikelyDuplicate = candidates.some((c) => c.relationship_type === 'possible_duplicate');
    if (!isLikelyDuplicate) {
      const earned = cleanImageUrl ? 25 : 15;
      db.prepare('UPDATE profiles SET points = points + ?, updated_at = ? WHERE id = ?').run(earned, now, req.user!.sub);
    }

    // Notify admins in matching mode
    const admins = db
      .prepare("SELECT id FROM profiles WHERE role = 'admin' AND is_demo = ?")
      .all(isDemo ? 1 : 0) as Array<{ id: string }>;
    for (const adm of admins) {
      db.prepare(
        `INSERT INTO notifications (id, user_id, report_id, title, message, notification_type, is_read, created_at)
         VALUES (?, ?, ?, ?, ?, 'new_report', 0, ?)`
      ).run(
        crypto.randomUUID(),
        adm.id,
        reportId,
        `New Report ${reportNumber}`,
        `${cleanTitle} at ${cleanAddr}`,
        now
      );
    }

    // Run Gemini AI image analysis if photo supplied
    let aiError: string | undefined;
    if (cleanImageUrl) {
      const aiOutcome = await runAndPersistReportAnalysis({ db, reportId });
      if (!aiOutcome.ok) aiError = aiOutcome.error;
    }

    const row = db
      .prepare(
        `SELECT dr.*, p.full_name as reporter_name, p.email as reporter_email
         FROM drainage_reports dr
         LEFT JOIN profiles p ON p.id = dr.user_id
         WHERE dr.id = ?`
      )
      .get(reportId) as Record<string, unknown>;

    const hydrated = hydrateReportRow(db, row, true);
    broadcastEvent(
      'report:created',
      { id: hydrated.id, report_number: hydrated.report_number, priority_level: hydrated.priority_level },
      { demoOnly: isDemo }
    );

    res.status(201).json({
      report: hydrated,
      duplicate_warnings: candidates,
      ai_warning: aiError || null,
    });
  });

  // List reports (role & mode scoped)
  router.get('/reports', requireAuth, (req: AuthenticatedRequest, res) => {
    const modeDemo = req.user?.is_demo ? 1 : req.query.mode === 'demo' && req.user?.role === 'admin' ? 1 : 0;
    const statusFilter = req.query.status ? String(req.query.status) : '';
    const categoryFilter = req.query.category ? String(req.query.category) : '';
    const priorityFilter = req.query.priority ? String(req.query.priority) : '';
    const search = req.query.q ? String(req.query.q).trim().toLowerCase() : '';
    const scope = req.query.scope ? String(req.query.scope) : '';
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
    const offset = (page - 1) * limit;

    const where: string[] = ['dr.is_demo = ?'];
    const params: Array<string | number> = [modeDemo];

    if (req.user!.role === 'citizen' || scope === 'mine') {
      where.push('dr.user_id = ?');
      params.push(req.user!.sub);
    } else if (req.user!.role === 'staff') {
      where.push(
        `EXISTS (SELECT 1 FROM report_assignments ra WHERE ra.report_id = dr.id AND ra.staff_id = ?)`
      );
      params.push(req.user!.sub);
    }

    if (statusFilter && VALID_STATUSES.has(statusFilter as ReportStatus)) {
      where.push('dr.status = ?');
      params.push(statusFilter);
    }
    if (categoryFilter && VALID_CATEGORIES.has(categoryFilter as ReportCategory)) {
      where.push('dr.category = ?');
      params.push(categoryFilter);
    }
    if (priorityFilter && ['low', 'medium', 'high', 'critical'].includes(priorityFilter)) {
      where.push('dr.priority_level = ?');
      params.push(priorityFilter);
    }
    if (search) {
      where.push('(LOWER(dr.title) LIKE ? OR LOWER(dr.address) LIKE ? OR LOWER(dr.report_number) LIKE ?)');
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    const whereClause = where.join(' AND ');
    const countRow = db
      .prepare(`SELECT COUNT(*) as total FROM drainage_reports dr WHERE ${whereClause}`)
      .get(...params) as { total: number };

    const rows = db
      .prepare(
        `SELECT dr.*, p.full_name as reporter_name, p.email as reporter_email
         FROM drainage_reports dr
         LEFT JOIN profiles p ON p.id = dr.user_id
         WHERE ${whereClause}
         ORDER BY dr.priority_score DESC, dr.created_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    const includePrivate = req.user!.role === 'admin' || req.user!.role === 'citizen' || req.user!.role === 'staff';
    res.json({
      reports: rows.map((r) => hydrateReportRow(db, r, includePrivate)),
      pagination: {
        page,
        limit,
        total: countRow.total,
        total_pages: Math.ceil(countRow.total / limit),
      },
    });
  });

  // Get single report by ID (authorization enforced)
  router.get('/reports/:id', optionalAuth, (req: AuthenticatedRequest, res) => {
    const row = db
      .prepare(
        `SELECT dr.*, p.full_name as reporter_name, p.email as reporter_email
         FROM drainage_reports dr
         LEFT JOIN profiles p ON p.id = dr.user_id
         WHERE dr.id = ? OR dr.report_number = ?`
      )
      .get(req.params.id, req.params.id) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }

    const isDemo = Boolean(row.is_demo);
    const isOwner = req.user?.sub === String(row.user_id);
    const isAdmin = req.user?.role === 'admin' && Boolean(req.user.is_demo) === isDemo;
    const isAssignedStaff =
      req.user?.role === 'staff' &&
      Boolean(
        db
          .prepare('SELECT id FROM report_assignments WHERE report_id = ? AND staff_id = ?')
          .get(String(row.id), req.user.sub)
      );

    if (!isDemo && !isOwner && !isAdmin && !isAssignedStaff) {
      res.status(403).json({ error: 'Not authorized to inspect private details of this report.' });
      return;
    }

    const includePrivate = isOwner || isAdmin || isAssignedStaff;
    res.json({ report: hydrateReportRow(db, row, includePrivate) });
  });

  // Admin status / priority update
  router.patch('/reports/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const { status, comment, priority_level } = req.body as {
      status?: ReportStatus;
      comment?: string;
      priority_level?: DrainageReport['priority_level'];
    };

    const existing = db.prepare('SELECT * FROM drainage_reports WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }

    if (Boolean(existing.is_demo) !== Boolean(req.user?.is_demo)) {
      res.status(403).json({ error: 'Cannot modify records across Demo and Live modes.' });
      return;
    }

    const now = new Date().toISOString();
    const oldStatus = String(existing.status);
    const nextStatus = status && VALID_STATUSES.has(status) ? status : (oldStatus as ReportStatus);
    const nextPriority =
      priority_level && ['low', 'medium', 'high', 'critical'].includes(priority_level)
        ? priority_level
        : String(existing.priority_level);
    const resolvedAt = nextStatus === 'resolved' ? now : (existing.resolved_at as string | null);

    db.prepare(
      `UPDATE drainage_reports SET status = ?, priority_level = ?, updated_at = ?, resolved_at = ? WHERE id = ?`
    ).run(nextStatus, nextPriority, now, resolvedAt, String(existing.id));

    if (nextStatus !== oldStatus || comment?.trim()) {
      db.prepare(
        `INSERT INTO status_history (id, report_id, changed_by, old_status, new_status, comment, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        String(existing.id),
        req.user!.sub,
        oldStatus,
        nextStatus,
        comment?.trim() || `Status updated to ${nextStatus.replace('_', ' ')}`,
        now
      );

      db.prepare(
        `INSERT INTO notifications (id, user_id, report_id, title, message, notification_type, is_read, created_at)
         VALUES (?, ?, ?, ?, ?, 'status_update', 0, ?)`
      ).run(
        crypto.randomUUID(),
        String(existing.user_id),
        String(existing.id),
        `Report ${String(existing.report_number)} Updated`,
        `Status changed from ${oldStatus.replace('_', ' ')} to ${nextStatus.replace('_', ' ')}.`,
        now
      );
    }

    db.prepare(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details, ip_address, created_at)
       VALUES (?, ?, 'report_updated', 'drainage_report', ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      req.user!.sub,
      String(existing.id),
      `status=${nextStatus}, priority=${nextPriority}`,
      req.ip || null,
      now
    );

    broadcastEvent(
      'report:updated',
      { id: String(existing.id), status: nextStatus, priority_level: nextPriority },
      { demoOnly: Boolean(existing.is_demo) }
    );

    const updated = db
      .prepare(
        `SELECT dr.*, p.full_name as reporter_name, p.email as reporter_email
         FROM drainage_reports dr LEFT JOIN profiles p ON p.id = dr.user_id WHERE dr.id = ?`
      )
      .get(String(existing.id)) as Record<string, unknown>;
    res.json({ report: hydrateReportRow(db, updated, true) });
  });

  // Citizen confirms an existing nearby report
  router.post('/reports/:id/confirm', requireAuth, (req: AuthenticatedRequest, res) => {
    const existing = db.prepare('SELECT * FROM drainage_reports WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    if (String(existing.user_id) === req.user!.sub) {
      res.status(400).json({ error: 'You cannot confirm your own report.' });
      return;
    }
    const already = db
      .prepare('SELECT id FROM report_confirmations WHERE report_id = ? AND user_id = ?')
      .get(String(existing.id), req.user!.sub);
    if (already) {
      res.status(409).json({ error: 'You have already confirmed this issue.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare('INSERT INTO report_confirmations (id, report_id, user_id, created_at) VALUES (?, ?, ?, ?)').run(
      crypto.randomUUID(),
      String(existing.id),
      req.user!.sub,
      now
    );
    db.prepare('UPDATE profiles SET points = points + 5, updated_at = ? WHERE id = ?').run(now, req.user!.sub);

    const countRow = db
      .prepare('SELECT COUNT(*) as cnt FROM report_confirmations WHERE report_id = ?')
      .get(String(existing.id)) as { cnt: number };

    res.json({ confirmations_count: countRow.cnt, points_awarded: 5 });
  });

  // Delete report (admin only)
  router.delete('/reports/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const existing = db.prepare('SELECT * FROM drainage_reports WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    if (Boolean(existing.is_demo) !== Boolean(req.user?.is_demo)) {
      res.status(403).json({ error: 'Cross-mode deletion denied.' });
      return;
    }
    db.prepare('DELETE FROM drainage_reports WHERE id = ?').run(String(existing.id));
    db.prepare(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details, ip_address, created_at)
       VALUES (?, ?, 'report_deleted', 'drainage_report', ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      req.user!.sub,
      String(existing.id),
      `Deleted report ${String(existing.report_number)}`,
      req.ip || null,
      new Date().toISOString()
    );
    res.json({ deleted: true });
  });

  // Standalone AI image analysis endpoint (with upload or existing URL)
  router.post('/ai/analyze-image', requireAuth, aiLimiter, upload.single('file'), async (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please attach a drainage image (JPEG, PNG, or WebP).' });
      return;
    }
    if (!ALLOWED_MIME_TYPES.has(file.mimetype) || !validateImageMagicBytes(file.buffer, file.mimetype)) {
      res.status(400).json({ error: 'Invalid or unsupported image file format.' });
      return;
    }
    const outcome = await analyzeDrainageImageWithGemini({
      imageBuffer: file.buffer,
      mimeType: file.mimetype,
      userTitle: req.body.title ? String(req.body.title) : undefined,
      userDescription: req.body.description ? String(req.body.description) : undefined,
    });
    if (!outcome.ok || !outcome.result) {
      res.status(502).json({ error: outcome.error || 'AI analysis failed.', model_name: outcome.modelName });
      return;
    }
    res.json({
      analysis: outcome.result,
      model_name: outcome.modelName,
      analyzed_at: new Date().toISOString(),
    });
  });

  // Re-run / retry AI analysis for a stored report
  router.post('/ai/analyze-report', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
    const { report_id } = req.body as { report_id?: string };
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
    if (req.user!.role !== 'admin' && String(report.user_id) !== req.user!.sub) {
      res.status(403).json({ error: 'Only the report owner or an administrator may trigger AI re-analysis.' });
      return;
    }
    const outcome = await runAndPersistReportAnalysis({ db, reportId: report_id });
    if (!outcome.ok) {
      res.status(502).json({ error: outcome.error || 'AI analysis failed.' });
      return;
    }
    const updated = db
      .prepare(
        `SELECT dr.*, p.full_name as reporter_name, p.email as reporter_email
         FROM drainage_reports dr LEFT JOIN profiles p ON p.id = dr.user_id WHERE dr.id = ?`
      )
      .get(report_id) as Record<string, unknown>;
    res.json({ report: hydrateReportRow(db, updated, true) });
  });

  router.get('/ai/results/:reportId', requireAuth, (req: AuthenticatedRequest, res) => {
    const report = db.prepare('SELECT user_id, is_demo FROM drainage_reports WHERE id = ?').get(req.params.reportId) as
      | { user_id: string; is_demo: number }
      | undefined;
    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    if (!report.is_demo && req.user!.role === 'citizen' && report.user_id !== req.user!.sub) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const analysis = db
      .prepare('SELECT * FROM ai_analyses WHERE report_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(req.params.reportId) as Record<string, unknown> | undefined;
    res.json({
      analysis: analysis
        ? {
            ...analysis,
            is_relevant: Boolean(analysis.is_relevant),
            visual_indicators: JSON.parse(String(analysis.visual_indicators || '[]')),
          }
        : null,
    });
  });

  // Grounded AI Report Assistant
  router.post('/ai/assistant', optionalAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
    const { message } = req.body as { message?: string };
    if (!message || !message.trim()) {
      res.status(400).json({ error: 'Please enter a question.' });
      return;
    }
    const result = await runReportAssistant({
      db,
      userId: req.user?.sub,
      role: req.user?.role,
      isDemo: req.user?.is_demo,
      message: message.trim(),
    });
    res.json(result);
  });

  return router;
}
