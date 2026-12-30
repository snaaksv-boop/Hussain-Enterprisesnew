import { Router } from 'express';
import { z } from 'zod';
import { all, get, getAllSettings, run } from '../db.ts';
import {
  createSession,
  destroySession,
  extractBearer,
  hasEnvAdminPasscode,
  hashPassword,
  loadAuthUser,
  logAudit,
  requireAuth,
  verifyEnvAdminPasscode,
  verifyPassword,
} from '../security.ts';

const router = Router();

router.get('/status', (_req, res) => {
  const settings = getAllSettings();
  const admin = get<{ id: number; name: string; email: string; password_hash: string | null }>(
    'SELECT id, name, email, password_hash FROM users WHERE is_super_admin = 1 AND deleted_at IS NULL ORDER BY id ASC LIMIT 1',
  );
  const setupRequired = Boolean(admin && !admin.password_hash && !hasEnvAdminPasscode());
  const branches = all<{ id: number; name: string; city: string; code: string }>(
    'SELECT id, name, city, code FROM branches WHERE deleted_at IS NULL ORDER BY id ASC',
  );
  res.json({
    setup_required: setupRequired,
    env_passcode_active: hasEnvAdminPasscode(),
    company_name: settings.company_name || 'Hussain Enterprise',
    company_gstin: settings.company_gstin || '18ADBPH0771R2Z6',
    suggested_admin_name: admin?.name || 'Parbej Musharof',
    suggested_admin_email: admin?.email || 'info@hussainenterprise.cloud',
    branches,
  });
});

router.post('/setup', (req, res) => {
  if (hasEnvAdminPasscode()) {
    res.status(403).json({ error: 'Setup is locked because ADMIN_PASSCODE is configured.' });
    return;
  }
  const schema = z.object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(160),
    password: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid name, email, and password (min 8 characters).' });
    return;
  }
  const { name, email, password } = parsed.data;
  const admin = get<{ id: number; password_hash: string | null }>(
    'SELECT id, password_hash FROM users WHERE is_super_admin = 1 AND deleted_at IS NULL ORDER BY id ASC LIMIT 1',
  );
  if (!admin || admin.password_hash) {
    res.status(409).json({ error: 'Super Admin account has already been configured.' });
    return;
  }
  const hash = hashPassword(password);
  const changed = run(
    'UPDATE users SET name = ?, email = LOWER(?), password_hash = ? WHERE id = ? AND password_hash IS NULL',
    name, email, hash, admin.id,
  ).changes;
  if (changed === 0) {
    res.status(409).json({ error: 'Super Admin account was already claimed.' });
    return;
  }
  const user = loadAuthUser(admin.id)!;
  const token = createSession(admin.id);
  logAudit({ user, module: 'auth', action: 'setup', entityId: admin.id, entityRef: email, summary: 'Claimed Super Admin account on first run.' });
  res.json({ token, user });
});

router.post('/login', (req, res) => {
  const schema = z.object({
    email: z.string().trim().email().max(160),
    password: z.string().min(1).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email and password.' });
    return;
  }
  const { email, password } = parsed.data;
  const row = get<{ id: number; password_hash: string | null; is_super_admin: number; active: number }>(
    'SELECT id, password_hash, is_super_admin, active FROM users WHERE LOWER(email) = LOWER(?) AND deleted_at IS NULL',
    email,
  );
  if (!row || !row.active) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  let ok = false;
  if (row.is_super_admin && hasEnvAdminPasscode()) {
    ok = verifyEnvAdminPasscode(password);
  } else {
    ok = verifyPassword(password, row.password_hash);
  }
  if (!ok) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  const user = loadAuthUser(row.id)!;
  const token = createSession(row.id);
  logAudit({ user, module: 'auth', action: 'login', entityId: row.id, entityRef: user.email, summary: `${user.name} signed in.` });
  res.json({ token, user });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.post('/logout', (req, res) => {
  const tok = extractBearer(req);
  if (tok) destroySession(tok);
  res.json({ ok: true });
});

router.post('/change-password', requireAuth, (req, res) => {
  const schema = z.object({
    current_password: z.string().min(1),
    new_password: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'New password must be at least 8 characters.' });
    return;
  }
  const row = get<{ password_hash: string | null; is_super_admin: number }>('SELECT password_hash, is_super_admin FROM users WHERE id = ?', req.user!.id);
  if (row?.is_super_admin && hasEnvAdminPasscode()) {
    res.status(400).json({ error: 'Update ADMIN_PASSCODE in environment secrets to change the administrator passcode.' });
    return;
  }
  if (!verifyPassword(parsed.data.current_password, row?.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }
  run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(parsed.data.new_password), req.user!.id);
  logAudit({ user: req.user, module: 'auth', action: 'change_password', entityId: req.user!.id, summary: 'User updated own password.' });
  res.json({ ok: true });
});

export default router;
