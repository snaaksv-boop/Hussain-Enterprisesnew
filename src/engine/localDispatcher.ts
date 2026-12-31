import {
  ackSyncChecksumsLocal,
  exportBrowserDbBytes,
  exportSyncTablesLocal,
  getLocalSyncStatusSnapshot,
  importSyncTablesLocal,
  initBrowserDb,
  loadBrowserDbBytes,
  markSyncMutation,
  resetBrowserDb,
} from './browserDb';
import {
  buildSuperAdminUser,
  getActiveErpUser,
  setActiveErpUser,
  type AuthUser,
} from './browserSecurity';
import { dispatchThroughRouters, type BrowserRouter, type DispatchResult } from './expressShim';

import { seedIfEmpty } from '../../server/seed.ts';
import coreRouter from '../../server/routes/core.ts';
import quotationsRouter from '../../server/routes/quotations.ts';
import tradeRouter from '../../server/routes/trade.ts';
import { partiesRouter } from '../../server/routes/parties.ts';
import { financeRouter } from '../../server/routes/finance.ts';
import { operationsRouter } from '../../server/routes/operations.ts';
import { adminRouter } from '../../server/routes/admin.ts';

const ROUTERS = [
  coreRouter,
  quotationsRouter,
  tradeRouter,
  partiesRouter,
  financeRouter,
  operationsRouter,
  adminRouter,
] as unknown as BrowserRouter[];

let booted = false;

export async function ensureEngineBooted(): Promise<void> {
  if (booted) return;
  await initBrowserDb();
  booted = true;
}

export function seedDefaultErpData(): void {
  seedIfEmpty();
}

export function wipeAndResetEngine(): void {
  resetBrowserDb();
}

export function exportEngineSnapshot(): Uint8Array | null {
  return exportBrowserDbBytes();
}

export async function restoreEngineSnapshot(bytes: Uint8Array): Promise<void> {
  await loadBrowserDbBytes(bytes);
  booted = true;
}

export function bindGoogleUserToErp(params: { name: string; email: string }): AuthUser {
  const erpUser = buildSuperAdminUser(params);
  setActiveErpUser(erpUser);
  return erpUser;
}

export function clearErpUser(): void {
  setActiveErpUser(null);
}

export async function dispatchLocalRequest(
  method: string,
  path: string,
  opts: {
    body?: unknown;
    query?: Record<string, string>;
  } = {},
): Promise<DispatchResult> {
  await ensureEngineBooted();
  const upperMethod = method.toUpperCase();
  const cleanPath = path.replace(/^\/api/, '').replace(/\/+$/, '') || '/';
  const query = opts.query || {};

  // Handle lightweight local sync endpoints directly (zero network!)
  if (cleanPath === '/health' && upperMethod === 'GET') {
    return {
      statusCode: 200,
      headers: {},
      body: { ok: true, mode: 'firebase-only', app: 'Hussain Enterprise ERP', ts: new Date().toISOString() },
      isText: false,
    };
  }
  if (cleanPath === '/sync/status' && upperMethod === 'GET') {
    return { statusCode: 200, headers: {}, body: getLocalSyncStatusSnapshot(), isText: false };
  }
  if (cleanPath === '/sync/export' && upperMethod === 'GET') {
    const raw = String(query.tables || '').trim();
    const list = raw ? raw.split(',').map((s) => s.trim()).filter(Boolean) : undefined;
    return { statusCode: 200, headers: {}, body: exportSyncTablesLocal(list), isText: false };
  }
  if (cleanPath === '/sync/ack' && upperMethod === 'POST') {
    const b = (opts.body || {}) as { checksums?: Record<string, string>; synced_at?: string; data_version?: number };
    return {
      statusCode: 200,
      headers: {},
      body: ackSyncChecksumsLocal({
        checksums: b.checksums || {},
        synced_at: b.synced_at,
        data_version: b.data_version,
      }),
      isText: false,
    };
  }
  if (cleanPath === '/sync/import' && upperMethod === 'POST') {
    const b = (opts.body || {}) as {
      tables?: Record<string, Record<string, unknown>[]>;
      data_version?: number;
      synced_at?: string;
    };
    return {
      statusCode: 200,
      headers: {},
      body: importSyncTablesLocal({
        tables: b.tables || {},
        data_version: b.data_version,
        synced_at: b.synced_at,
      }),
      isText: false,
    };
  }

  const result = await dispatchThroughRouters(
    ROUTERS,
    upperMethod,
    cleanPath,
    query,
    opts.body,
    getActiveErpUser(),
  );

  if (!result) {
    return { statusCode: 404, headers: {}, body: { error: `Route not found: ${upperMethod} ${path}` }, isText: false };
  }

  if (
    upperMethod !== 'GET' &&
    result.statusCode >= 200 &&
    result.statusCode < 300 &&
    !cleanPath.startsWith('/auth/') &&
    !cleanPath.startsWith('/sync/')
  ) {
    markSyncMutation();
  }

  return result;
}
