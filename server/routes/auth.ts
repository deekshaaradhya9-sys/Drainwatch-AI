import crypto from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import type { DatabaseSync } from 'node:sqlite';
import {
  clearSessionCookie,
  hashPassword,
  requireAuth,
  requireRole,
  setSessionCookie,
  signAuthToken,
  verifyPassword,
  type AuthenticatedRequest,
} from '../security.ts';
import type { UserProfile, UserRole } from '../../src/types/drainwatch.ts';

function sanitizeProfile(row: Record<string, unknown>): UserProfile {
  return {
    id: String(row.id),
    full_name: String(row.full_name),
    email: String(row.email),
    phone: row.phone ? String(row.phone) : null,
    role: row.role as UserRole,
    area: row.area ? String(row.area) : null,
    avatar_url: row.avatar_url ? String(row.avatar_url) : null,
    points: Number(row.points ?? 0),
    show_on_leaderboard: Boolean(row.show_on_leaderboard),
    email_verified: Boolean(row.email_verified),
    is_demo: Boolean(row.is_demo),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function createAuthRouter(db: DatabaseSync): express.Router {
  const router = express.Router();

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 35,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please wait a few minutes.' },
  });

  router.get('/auth/admin-status', (_req, res) => {
    const row = db
      .prepare("SELECT COUNT(*) as cnt FROM profiles WHERE role = 'admin' AND is_demo = 0")
      .get() as { cnt: number };
    const envPasscodeSet = Boolean(process.env.ADMIN_PASSCODE?.trim());
    res.json({
      hasLiveAdmin: row.cnt > 0,
      hasEnvPasscode: envPasscodeSet,
    });
  });

  router.post('/auth/bootstrap-admin', authLimiter, (req, res) => {
    const { full_name, email, password, passcode } = req.body as {
      full_name?: string;
      email?: string;
      password?: string;
      passcode?: string;
    };

    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    const existingAdmin = db
      .prepare("SELECT id FROM profiles WHERE role = 'admin' AND is_demo = 0 LIMIT 1")
      .get();

    if (envPasscode) {
      if (!passcode || passcode !== envPasscode) {
        res.status(403).json({ error: 'Invalid administrator setup passcode.' });
        return;
      }
    } else if (existingAdmin) {
      res.status(403).json({
        error: 'An administrator account has already been claimed. Sign in with existing admin credentials.',
      });
      return;
    }

    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(full_name || '').trim();
    if (!cleanName || cleanName.length < 2 || !cleanEmail.includes('@') || !password || password.length < 8) {
      res.status(400).json({ error: 'Provide full name, valid email, and password (minimum 8 characters).' });
      return;
    }

    const duplicate = db.prepare('SELECT id FROM profiles WHERE email = ?').get(cleanEmail);
    if (duplicate) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const pwHash = hashPassword(password);

    db.prepare(
      `INSERT INTO profiles (id, full_name, email, password_hash, role, area, points, show_on_leaderboard, email_verified, is_demo, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'admin', 'Municipal Command HQ', 0, 0, 1, 0, ?, ?)`
    ).run(id, cleanName, cleanEmail, pwHash, now, now);

    db.prepare(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details, ip_address, created_at)
       VALUES (?, ?, 'admin_bootstrapped', 'profile', ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), id, id, 'Live administrator account initialized', req.ip || null, now);

    const token = signAuthToken({ sub: id, email: cleanEmail, role: 'admin', is_demo: false });
    setSessionCookie(req, res, token);
    const userRow = db.prepare('SELECT * FROM profiles WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ token, user: sanitizeProfile(userRow) });
  });

  router.post('/auth/register', authLimiter, (req, res) => {
    const { full_name, email, phone, area, password } = req.body as {
      full_name?: string;
      email?: string;
      phone?: string;
      area?: string;
      password?: string;
    };

    const cleanName = String(full_name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanName || cleanName.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.endsWith('.demo')) {
      res.status(400).json({ error: 'Please provide a valid personal or organization email address.' });
      return;
    }
    if (!password || password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }

    const exists = db.prepare('SELECT id FROM profiles WHERE email = ?').get(cleanEmail);
    if (exists) {
      res.status(409).json({ error: 'Email is already registered.' });
      return;
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const pwHash = hashPassword(password);

    // Public registration strictly assigns 'citizen' role — never accepts role from client
    db.prepare(
      `INSERT INTO profiles (id, full_name, email, phone, password_hash, role, area, points, show_on_leaderboard, email_verified, is_demo, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'citizen', ?, 10, 1, 1, 0, ?, ?)`
    ).run(id, cleanName, cleanEmail, phone?.trim() || null, pwHash, area?.trim() || null, now, now);

    db.prepare(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details, ip_address, created_at)
       VALUES (?, ?, 'citizen_registered', 'profile', ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), id, id, 'Public citizen registration', req.ip || null, now);

    const token = signAuthToken({ sub: id, email: cleanEmail, role: 'citizen', is_demo: false });
    setSessionCookie(req, res, token);
    const userRow = db.prepare('SELECT * FROM profiles WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ token, user: sanitizeProfile(userRow) });
  });

  router.post('/auth/login', authLimiter, (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const row = db
      .prepare('SELECT * FROM profiles WHERE email = ? AND is_demo = 0')
      .get(cleanEmail) as Record<string, unknown> | undefined;

    if (!row || !row.password_hash || !verifyPassword(password, String(row.password_hash))) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = sanitizeProfile(row);
    const token = signAuthToken({ sub: user.id, email: user.email, role: user.role, is_demo: false });
    setSessionCookie(req, res, token);
    res.json({ token, user });
  });

  router.post('/auth/demo-login', authLimiter, (req, res) => {
    const { role } = req.body as { role?: UserRole };
    const allowed: UserRole[] = ['citizen', 'staff', 'admin'];
    const targetRole: UserRole = allowed.includes(role as UserRole) ? (role as UserRole) : 'citizen';

    const row = db
      .prepare('SELECT * FROM profiles WHERE role = ? AND is_demo = 1 ORDER BY created_at ASC LIMIT 1')
      .get(targetRole) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({ error: 'Demo profile not initialized.' });
      return;
    }

    const user = sanitizeProfile(row);
    const token = signAuthToken({ sub: user.id, email: user.email, role: user.role, is_demo: true });
    setSessionCookie(req, res, token);
    res.json({ token, user, isDemoSession: true });
  });

  router.post('/auth/forgot-password', authLimiter, (req, res) => {
    const { email } = req.body as { email?: string };
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail) {
      res.status(400).json({ error: 'Email address is required.' });
      return;
    }
    const row = db
      .prepare('SELECT id FROM profiles WHERE email = ? AND is_demo = 0')
      .get(cleanEmail) as { id: string } | undefined;

    if (row) {
      const resetToken = crypto.randomBytes(20).toString('hex');
      const expires = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      db.prepare('UPDATE profiles SET reset_token = ?, reset_token_expires = ? WHERE id = ?').run(
        resetToken,
        expires,
        row.id
      );
    }

    // Never leak whether email exists in database
    res.json({
      message:
        'If an active account matches this email, a password reset instruction has been logged for verification. Contact your system administrator if SMTP delivery is disabled.',
    });
  });

  router.post('/auth/reset-password', authLimiter, (req, res) => {
    const { token, new_password } = req.body as { token?: string; new_password?: string };
    if (!token || !new_password || new_password.length < 8) {
      res.status(400).json({ error: 'Valid reset token and new password (min 8 characters) are required.' });
      return;
    }
    const now = new Date().toISOString();
    const row = db
      .prepare('SELECT id FROM profiles WHERE reset_token = ? AND reset_token_expires > ? AND is_demo = 0')
      .get(token, now) as { id: string } | undefined;
    if (!row) {
      res.status(400).json({ error: 'Reset token is invalid or expired.' });
      return;
    }
    db.prepare('UPDATE profiles SET password_hash = ?, reset_token = NULL, reset_token_expires = NULL, updated_at = ? WHERE id = ?').run(
      hashPassword(new_password),
      now,
      row.id
    );
    res.json({ message: 'Password updated successfully. You may now sign in.' });
  });

  router.post('/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  router.get('/profile', requireAuth, (req: AuthenticatedRequest, res) => {
    const row = db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.user!.sub) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    res.json({ user: sanitizeProfile(row) });
  });

  router.patch('/profile', requireAuth, (req: AuthenticatedRequest, res) => {
    const { full_name, phone, area, show_on_leaderboard } = req.body as {
      full_name?: string;
      phone?: string;
      area?: string;
      show_on_leaderboard?: boolean;
    };

    const now = new Date().toISOString();
    const existing = db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.user!.sub) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }

    const nextName = full_name?.trim() ? full_name.trim() : String(existing.full_name);
    const nextPhone = phone !== undefined ? (phone?.trim() || null) : (existing.phone as string | null);
    const nextArea = area !== undefined ? (area?.trim() || null) : (existing.area as string | null);
    const nextShow =
      typeof show_on_leaderboard === 'boolean' ? (show_on_leaderboard ? 1 : 0) : Number(existing.show_on_leaderboard);

    db.prepare(
      'UPDATE profiles SET full_name = ?, phone = ?, area = ?, show_on_leaderboard = ?, updated_at = ? WHERE id = ?'
    ).run(nextName, nextPhone, nextArea, nextShow, now, req.user!.sub);

    const updated = db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.user!.sub) as Record<string, unknown>;
    res.json({ user: sanitizeProfile(updated) });
  });

  router.get('/admin/users', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const mode = req.query.mode === 'demo' || req.user?.is_demo ? 1 : 0;
    const rows = db
      .prepare('SELECT * FROM profiles WHERE is_demo = ? ORDER BY role ASC, created_at DESC')
      .all(mode) as Array<Record<string, unknown>>;
    res.json({ users: rows.map(sanitizeProfile) });
  });

  router.patch('/admin/users/:id/role', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const targetId = req.params.id;
    const { role } = req.body as { role?: UserRole };
    if (!role || !['citizen', 'staff', 'admin'].includes(role)) {
      res.status(400).json({ error: 'Invalid role specified.' });
      return;
    }
    if (req.user?.is_demo) {
      res.status(403).json({ error: 'Role modification is disabled in Demo Evaluation mode.' });
      return;
    }
    const target = db.prepare('SELECT * FROM profiles WHERE id = ? AND is_demo = 0').get(targetId) as
      | Record<string, unknown>
      | undefined;
    if (!target) {
      res.status(404).json({ error: 'User profile not found.' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE profiles SET role = ?, updated_at = ? WHERE id = ?').run(role, now, targetId);
    db.prepare(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details, ip_address, created_at)
       VALUES (?, ?, 'role_updated', 'profile', ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), req.user!.sub, targetId, `Role changed to ${role}`, req.ip || null, now);

    const updated = db.prepare('SELECT * FROM profiles WHERE id = ?').get(targetId) as Record<string, unknown>;
    res.json({ user: sanitizeProfile(updated) });
  });

  return router;
}
