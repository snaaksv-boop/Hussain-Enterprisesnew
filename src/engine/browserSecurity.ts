import { all, get, run } from './browserDb';
import type { ShimNext, ShimRequest, ShimResponse } from './expressShim';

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

let activeErpUser: AuthUser | null = null;
const uploadMemoryStore = new Map<string, { dataUrl: string; mime: string; name: string }>();

export function setActiveErpUser(user: AuthUser | null): void {
  activeErpUser = user;
}

export function getActiveErpUser(): AuthUser | null {
  return activeErpUser;
}

export function buildSuperAdminUser(params: { name: string; email: string }): AuthUser {
  const firstBranch = get<{ id: number; name: string }>('SELECT id, name FROM branches WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 1');
  const adminRole = get<{ id: number; name: string }>(`SELECT id, name FROM roles WHERE name = 'Admin' LIMIT 1`);
  const permissions: Record<string, Record<ActionName, boolean>> = {};
  for (const mod of MODULES) {
    permissions[mod] = { view: true, create: true, edit: true, delete: true, approve: true };
  }
  return {
    id: 1,
    name: params.name || 'Administrator',
    email: params.email,
    phone: '',
    role_id: adminRole?.id || 1,
    role_name: adminRole?.name || 'Admin',
    branch_id: firstBranch?.id || 1,
    branch_name: firstBranch?.name || 'Jalukbari Head Office',
    is_head_office: true,
    is_super_admin: true,
    permissions,
  };
}

export function hashPassword(_password: string): string {
  // Password-based auth is replaced by Google Sign-In in Firebase-only mode.
  return 'google-auth-only';
}

export function verifyPassword(): boolean {
  return false;
}

export function hasEnvAdminPasscode(): boolean {
  return false;
}

export function verifyEnvAdminPasscode(): boolean {
  return false;
}

export function createSession(): string {
  return '';
}

export function destroySession(): void {
  // no-op
}

export function loadAuthUser(_userId: number): AuthUser | null {
  return activeErpUser;
}

export function extractBearer(): string | null {
  return null;
}

export function requireAuth(req: ShimRequest, res: ShimResponse, next: ShimNext): void {
  if (!activeErpUser) {
    res.status(401).json({ error: 'Please sign in with Google to continue.' });
    return;
  }
  req.user = activeErpUser;
  next();
}

export function hasPermission(user: AuthUser | undefined, module: string, action: ActionName): boolean {
  if (!user) return false;
  if (user.is_super_admin) return true;
  return Boolean(user.permissions[module]?.[action]);
}

export function requirePermission(module: string, action: ActionName) {
  return (req: ShimRequest, res: ShimResponse, next: ShimNext): void => {
    if (!hasPermission(req.user, module, action)) {
      res.status(403).json({ error: `Permission denied: ${action} on ${module.replace(/_/g, ' ')}.` });
      return;
    }
    next();
  };
}

export function resolveBranchScope(req: ShimRequest): number | null {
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

export function resolveWriteBranch(req: ShimRequest): number {
  const user = req.user;
  const bodyObj = (req.body || {}) as Record<string, unknown>;
  const bodyBranch = bodyObj.branch_id ? Number(bodyObj.branch_id) : null;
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
  try {
    run(
      `INSERT INTO audit_logs (user_id, user_name, branch_id, module, action, entity_id, entity_ref, summary)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      params.user?.id ?? null,
      params.user?.name || activeErpUser?.name || 'System',
      params.branchId ?? params.user?.branch_id ?? null,
      params.module,
      params.action,
      params.entityId ?? null,
      params.entityRef || '',
      params.summary,
    );
  } catch { /* non-fatal */ }
}

export function saveBase64Upload(params: {
  dataUrl: string;
  originalName: string;
  category: string;
  userId: number | null;
}): { id: string; original_name: string; mime_type: string; size_bytes: number } {
  const m = /^data:([a-zA-Z0-9/+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(params.dataUrl.trim());
  if (!m) throw new Error('Invalid file format.');
  const mime = m[1];
  if (!['image/png', 'image/jpeg', 'image/webp', 'application/pdf'].includes(mime)) {
    throw new Error('Only PNG, JPEG, WEBP images and PDF documents are allowed.');
  }
  const id = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `upl_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const sizeBytes = Math.round((m[2].length * 3) / 4);
  if (sizeBytes > 2 * 1024 * 1024) {
    throw new Error('File must be under 2 MB in Firebase-only mode.');
  }
  const safeOriginal = params.originalName.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120) || 'file';
  uploadMemoryStore.set(id, { dataUrl: params.dataUrl, mime, name: safeOriginal });
  run(
    `INSERT INTO uploads (id, original_name, stored_name, mime_type, size_bytes, category, uploaded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id,
    safeOriginal,
    id,
    mime,
    sizeBytes,
    params.category.slice(0, 40),
    params.userId,
  );
  return { id, original_name: safeOriginal, mime_type: mime, size_bytes: sizeBytes };
}

export function resolveUploadFilePath(storedName: string): string | null {
  return uploadMemoryStore.has(storedName) ? storedName : null;
}

export function getUploadDataUrl(id: string): string | null {
  return uploadMemoryStore.get(id)?.dataUrl || null;
}

export function csvEscape(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

// Keep unused `all` imported safely for future RBAC lookup parity
void all;
