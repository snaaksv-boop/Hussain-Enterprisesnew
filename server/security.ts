import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';
import { all, get, run, UPLOAD_DIR } from './db.ts';

export const MODULES = [
  'dashboard',
  'quotations',
  'combos',
  'sales',
  'purchases',
  'inventory',
  'customers',
  'suppliers',
  'payments',
  'expenses',
  'accounting',
  'solar_projects',
  'pm_surya_ghar',
  'hr',
  'reports',
  'branches',
  'users',
  'settings',
] as const;

export type ActionName = 'view' | 'create' | 'edit' | 'delete' | 'approve';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  phone: string;
  role_id: number;
  role_name: string;
  branch_id: number | null;
  branch_name: string | null;
  is_head_office: boolean;
  is_super_admin: boolean;
  permissions: Record<string, Record<ActionName, boolean>>;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored || !password) return false;
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hasEnvAdminPasscode(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length >= 6);
}

export function verifyEnvAdminPasscode(input: string): boolean {
  const secret = process.env.ADMIN_PASSCODE?.trim();
  if (!secret || secret.length < 6 || !input) return false;
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(secret).digest();
  return crypto.timingSafeEqual(a, b);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(userId: number): string {
  const raw = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7).toISOString();
  run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', hashToken(raw), userId, expiresAt);
  return raw;
}

export function destroySession(token: string): void {
  run('DELETE FROM sessions WHERE token_hash = ?', hashToken(token));
}

export function loadAuthUser(userId: number): AuthUser | null {
  const row = get<{
    id: number;
    name: string;
    email: string;
    phone: string;
    role_id: number;
    role_name: string;
    branch_id: number | null;
    branch_name: string | null;
    is_head_office: number | null;
    is_super_admin: number;
    active: number;
  }>(
    `SELECT u.id, u.name, u.email, u.phone, u.role_id, r.name AS role_name,
            u.branch_id, b.name AS branch_name, b.is_head_office, u.is_super_admin, u.active
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN branches b ON b.id = u.branch_id
     WHERE u.id = ? AND u.deleted_at IS NULL`,
    userId,
  );
  if (!row || !row.active) return null;

  const perms = all<{
    module: string;
    can_view: number;
    can_create: number;
    can_edit: number;
    can_delete: number;
    can_approve: number;
  }>('SELECT * FROM role_permissions WHERE role_id = ?', row.role_id);

  const permissions: Record<string, Record<ActionName, boolean>> = {};
  for (const mod of MODULES) {
    if (row.is_super_admin) {
      permissions[mod] = { view: true, create: true, edit: true, delete: true, approve: true };
    } else {
      const p = perms.find((x) => x.module === mod);
      permissions[mod] = {
        view: Boolean(p?.can_view),
        create: Boolean(p?.can_create),
        edit: Boolean(p?.can_edit),
        delete: Boolean(p?.can_delete),
        approve: Boolean(p?.can_approve),
      };
    }
  }

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role_id: row.role_id,
    role_name: row.role_name,
    branch_id: row.branch_id,
    branch_name: row.branch_name,
    is_head_office: Boolean(row.is_head_office) || row.branch_id === null,
    is_super_admin: Boolean(row.is_super_admin),
    permissions,
  };
}

export function extractBearer(req: Request): string | null {
  const hdr = req.headers.authorization;
  if (!hdr || !hdr.startsWith('Bearer ')) return null;
  const tok = hdr.slice(7).trim();
  return tok.length >= 20 ? tok : null;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const sess = get<{ user_id: number; expires_at: string }>(
    'SELECT user_id, expires_at FROM sessions WHERE token_hash = ?',
    hashToken(token),
  );
  if (!sess || new Date(sess.expires_at).getTime() < Date.now()) {
    if (sess) run('DELETE FROM sessions WHERE token_hash = ?', hashToken(token));
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }
  const user = loadAuthUser(sess.user_id);
  if (!user) {
    res.status(401).json({ error: 'Account inactive or not found.' });
    return;
  }
  req.user = user;
  next();
}

export function hasPermission(user: AuthUser | undefined, module: string, action: ActionName): boolean {
  if (!user) return false;
  if (user.is_super_admin) return true;
  return Boolean(user.permissions[module]?.[action]);
}

export function requirePermission(module: string, action: ActionName) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!hasPermission(req.user, module, action)) {
      res.status(403).json({ error: `Permission denied: ${action} on ${module.replace(/_/g, ' ')}.` });
      return;
    }
    next();
  };
}

export function resolveBranchScope(req: Request): number | null {
  const user = req.user;
  if (!user) return null;
  const requested = req.query.branch_id;
  const canSeeAll = user.is_super_admin || user.role_name === 'Admin' || user.role_name === 'Accountant' || user.is_head_office;
  if (!canSeeAll && user.branch_id) {
    return user.branch_id;
  }
  if (requested === undefined || requested === '' || requested === 'all') {
    return null;
  }
  const id = Number(requested);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export function resolveWriteBranch(req: Request): number {
  const user = req.user;
  const bodyBranch = req.body?.branch_id ? Number(req.body.branch_id) : null;
  if (user && !user.is_super_admin && !user.is_head_office && user.branch_id && user.role_name !== 'Admin') {
    return user.branch_id;
  }
  if (bodyBranch && Number.isInteger(bodyBranch) && bodyBranch > 0) {
    const exists = get<{ id: number }>('SELECT id FROM branches WHERE id = ? AND deleted_at IS NULL', bodyBranch);
    if (exists) return exists.id;
  }
  if (user?.branch_id) return user.branch_id;
  const first = get<{ id: number }>('SELECT id FROM branches WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 1');
  return first?.id || 1;
}

export function isValidId(raw: unknown): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function logAudit(params: {
  user?: AuthUser;
  branchId?: number | null;
  module: string;
  action: string;
  entityId?: number | null;
  entityRef?: string;
  summary: string;
}): void {
  run(
    `INSERT INTO audit_logs (user_id, user_name, branch_id, module, action, entity_id, entity_ref, summary)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    params.user?.id ?? null,
    params.user?.name || 'System',
    params.branchId ?? params.user?.branch_id ?? null,
    params.module,
    params.action,
    params.entityId ?? null,
    params.entityRef || '',
    params.summary,
  );
}

const ALLOWED_SIGNATURES: Array<{ mime: string; ext: string; match: (b: Buffer) => boolean }> = [
  { mime: 'image/png', ext: '.png', match: (b) => b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { mime: 'image/jpeg', ext: '.jpg', match: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/webp', ext: '.webp', match: (b) => b.length >= 12 && b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP' },
  { mime: 'application/pdf', ext: '.pdf', match: (b) => b.length >= 5 && b.subarray(0, 5).toString('ascii') === '%PDF-' },
];

export function saveBase64Upload(params: {
  dataUrl: string;
  originalName: string;
  category: string;
  userId: number | null;
}): { id: string; original_name: string; mime_type: string; size_bytes: number } {
  const m = /^data:([a-zA-Z0-9/+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(params.dataUrl.trim());
  if (!m) throw new Error('Invalid file format.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
    throw new Error('File must be between 1 byte and 5 MB.');
  }
  const detected = ALLOWED_SIGNATURES.find((s) => s.match(buf));
  if (!detected) {
    throw new Error('Only PNG, JPEG, WEBP images and PDF documents are allowed.');
  }
  const id = crypto.randomUUID();
  const storedName = `${id}${detected.ext}`;
  const fullPath = path.resolve(UPLOAD_DIR, storedName);
  if (!fullPath.startsWith(UPLOAD_DIR + path.sep)) {
    throw new Error('Invalid storage path.');
  }
  fs.writeFileSync(fullPath, buf);
  const safeOriginal = params.originalName.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120) || `file${detected.ext}`;
  run(
    `INSERT INTO uploads (id, original_name, stored_name, mime_type, size_bytes, category, uploaded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id,
    safeOriginal,
    storedName,
    detected.mime,
    buf.length,
    params.category.slice(0, 40),
    params.userId,
  );
  return { id, original_name: safeOriginal, mime_type: detected.mime, size_bytes: buf.length };
}

export function resolveUploadFilePath(storedName: string): string | null {
  const safe = path.basename(storedName);
  if (safe !== storedName || !/^[0-9a-f-]+\.(png|jpg|webp|pdf)$/i.test(safe)) return null;
  const full = path.resolve(UPLOAD_DIR, safe);
  if (!full.startsWith(UPLOAD_DIR + path.sep)) return null;
  if (!fs.existsSync(full)) return null;
  return full;
}

export function csvEscape(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}
