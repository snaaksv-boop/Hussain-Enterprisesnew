import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import { ERP_SCHEMA_SQL } from './schema';

export const SYNC_TABLES = [
  'settings',
  'branches',
  'roles',
  'role_permissions',
  'products',
  'branch_stock',
  'stock_movements',
  'combos',
  'combo_items',
  'combo_versions',
  'customers',
  'customer_followups',
  'suppliers',
  'bank_accounts',
  'quotations',
  'quotation_items',
  'invoices',
  'invoice_items',
  'delivery_challans',
  'delivery_challan_items',
  'sales_returns',
  'purchases',
  'purchase_items',
  'purchase_returns',
  'payments',
  'expense_categories',
  'expenses',
  'accounting_entries',
  'solar_projects',
  'pm_surya_ghar',
  'employees',
  'attendance',
  'leaves',
  'salary_advances',
  'salary_payments',
] as const;

const SYNC_TABLE_SET = new Set<string>(SYNC_TABLES);
const INTERNAL_SETTING_PREFIX = 'firebase_';
const META_KEYS = {
  version: 'firebase_data_version',
  lastMutation: 'firebase_last_mutation_at',
  lastCloudSync: 'firebase_last_cloud_sync_at',
  checksums: 'firebase_table_checksums',
  syncedVersion: 'firebase_synced_data_version',
} as const;

let sqlDb: Database | null = null;
let initPromise: Promise<Database> | null = null;
let sqlModulePromise: ReturnType<typeof initSqlJs> | null = null;

function getSqlModule() {
  if (!sqlModulePromise) {
    sqlModulePromise = initSqlJs({
      locateFile: () => '/sql-wasm.wasm',
    });
  }
  return sqlModulePromise;
}

function requireDb(): Database {
  if (!sqlDb) {
    throw new Error('ERP engine is not initialized yet.');
  }
  return sqlDb;
}

function normalizeParam(val: unknown): SqlValue {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') return val;
  if (val instanceof Uint8Array) return val;
  return String(val);
}

/**
 * Compatible facade matching server/db.ts `db.exec(...)` / `db.prepare(...)`.
 */
export const db = {
  exec(sql: string): void {
    requireDb().exec(sql);
  },
  prepare(sql: string) {
    return {
      all: (...params: unknown[]) => all(sql, ...params),
      get: (...params: unknown[]) => get(sql, ...params),
      run: (...params: unknown[]) => run(sql, ...params),
    };
  },
};

export async function initBrowserDb(): Promise<Database> {
  if (sqlDb) return sqlDb;
  if (!initPromise) {
    initPromise = (async () => {
      const SQL = await getSqlModule();
      const instance = new SQL.Database();
      instance.exec('PRAGMA foreign_keys = ON;');
      instance.exec(ERP_SCHEMA_SQL);
      sqlDb = instance;
      return instance;
    })();
  }
  return initPromise;
}

export function exportBrowserDbBytes(): Uint8Array | null {
  if (!sqlDb) return null;
  try {
    return sqlDb.export();
  } catch {
    return null;
  }
}

export async function loadBrowserDbBytes(bytes: Uint8Array): Promise<Database> {
  const SQL = await getSqlModule();
  const prev = sqlDb;
  const instance = new SQL.Database(bytes);
  instance.exec('PRAGMA foreign_keys = ON;');
  instance.exec(ERP_SCHEMA_SQL);
  sqlDb = instance;
  initPromise = Promise.resolve(instance);
  if (prev) {
    try { prev.close(); } catch { /* ignore */ }
  }
  return instance;
}

export function resetBrowserDb(): void {
  if (!sqlDb) return;
  sqlDb.exec('PRAGMA foreign_keys = OFF;');
  try {
    for (const t of SYNC_TABLES) {
      sqlDb.exec(`DELETE FROM ${t};`);
    }
    sqlDb.exec(`DELETE FROM audit_logs; DELETE FROM users; DELETE FROM sessions;`);
    try {
      sqlDb.exec(`DELETE FROM sqlite_sequence;`);
    } catch { /* ignore */ }
  } finally {
    sqlDb.exec('PRAGMA foreign_keys = ON;');
  }
}

export function initSchema(): void {
  requireDb().exec(ERP_SCHEMA_SQL);
}

export function all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
  const database = requireDb();
  const stmt = database.prepare(sql);
  try {
    if (params.length > 0) {
      stmt.bind(params.map(normalizeParam));
    }
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as unknown as T);
    }
    return rows;
  } finally {
    stmt.free();
  }
}

export function get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T | undefined {
  const rows = all<T>(sql, ...params);
  return rows.length > 0 ? rows[0] : undefined;
}

export function run(sql: string, ...params: unknown[]): { changes: number; lastInsertRowid: number } {
  const database = requireDb();
  const bound = params.map(normalizeParam);
  database.run(sql, bound);
  const changes = database.getRowsModified();
  const idRes = get<{ id: number }>('SELECT last_insert_rowid() AS id');
  return { changes, lastInsertRowid: Number(idRes?.id || 0) };
}

let txDepth = 0;
export function transaction<T>(fn: () => T): T {
  const database = requireDb();
  const isOuter = txDepth === 0;
  txDepth += 1;
  if (isOuter) database.exec('BEGIN TRANSACTION;');
  try {
    const result = fn();
    if (isOuter) database.exec('COMMIT;');
    return result;
  } catch (err) {
    if (isOuter) {
      try { database.exec('ROLLBACK;'); } catch { /* ignore */ }
    }
    throw err;
  } finally {
    txDepth -= 1;
  }
}

export function getAllSettings(): Record<string, string> {
  const rows = all<{ key: string; value: string }>(
    `SELECT key, value FROM settings WHERE key NOT LIKE 'firebase_%'`,
  );
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = String(r.value ?? '');
  return map;
}

export function setSetting(key: string, value: string): void {
  run(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    key,
    value,
  );
}

export function getFinancialYear(dateIso?: string): string {
  const d = dateIso ? new Date(`${dateIso}T00:00:00`) : new Date();
  const year = d.getFullYear();
  const month = d.getMonth() + 1;
  if (month >= 4) {
    return `${year}-${String(year + 1).slice(-2)}`;
  }
  return `${year - 1}-${String(year).slice(-2)}`;
}

export function nextSequence(seqKey: string, prefix: string, pad = 4): string {
  return transaction(() => {
    const row = get<{ value: string }>('SELECT value FROM settings WHERE key = ?', seqKey);
    const current = Math.max(1, Number(row?.value) || 1);
    setSetting(seqKey, String(current + 1));
    return `${prefix}${String(current).padStart(pad, '0')}`;
  });
}

// --- Pure JS fast deterministic checksum for Firebase dirty-table sync ---
function fastChecksum(str: string): string {
  let h1 = 0xdeadbeef ^ str.length;
  let h2 = 0x41c6ce57 ^ str.length;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}_${str.length.toString(16)}`;
}

function sanitizeValue(val: unknown): string | number | boolean | null {
  if (val === undefined || val === null) return null;
  if (typeof val === 'string' || typeof val === 'boolean') return val;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val instanceof Uint8Array) return null;
  return String(val);
}

export function readSyncTableRows(tableName: string): Record<string, string | number | boolean | null>[] {
  if (!SYNC_TABLE_SET.has(tableName)) return [];
  const raw =
    tableName === 'settings'
      ? all(`SELECT * FROM settings WHERE key NOT LIKE 'firebase_%' ORDER BY key ASC`)
      : all(`SELECT * FROM ${tableName}`);
  return raw.map((row) => {
    const clean: Record<string, string | number | boolean | null> = {};
    for (const [k, v] of Object.entries(row)) {
      clean[k] = sanitizeValue(v);
    }
    return clean;
  });
}

export function computeRowsChecksum(rows: Record<string, unknown>[]): string {
  return fastChecksum(JSON.stringify(rows));
}

function getMetaSetting(key: string): string {
  const row = get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return row?.value ?? '';
}

function getStoredChecksums(): Record<string, string> {
  try {
    const raw = getMetaSetting(META_KEYS.checksums);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
  } catch { /* ignore */ }
  return {};
}

export function markSyncMutation(): void {
  try {
    const current = Math.max(0, Number(getMetaSetting(META_KEYS.version)) || 0);
    setSetting(META_KEYS.version, String(current + 1));
    setSetting(META_KEYS.lastMutation, new Date().toISOString());
  } catch { /* ignore */ }
}

export function getLocalSyncStatusSnapshot() {
  const dataVersion = Math.max(0, Number(getMetaSetting(META_KEYS.version)) || 0);
  const syncedVersion = Math.max(0, Number(getMetaSetting(META_KEYS.syncedVersion)) || 0);
  const lastMutationAt = getMetaSetting(META_KEYS.lastMutation) || null;
  const lastCloudSyncAt = getMetaSetting(META_KEYS.lastCloudSync) || null;
  const companyName = getMetaSetting('company_name') || 'Hussain Enterprise';
  const storedChecksums = getStoredChecksums();

  const tableCounts: Record<string, number> = {};
  const tableChecksums: Record<string, string> = {};
  const dirtyTables: string[] = [];
  let totalRecords = 0;

  for (const t of SYNC_TABLES) {
    const rows = readSyncTableRows(t);
    const checksum = computeRowsChecksum(rows);
    tableCounts[t] = rows.length;
    tableChecksums[t] = checksum;
    totalRecords += rows.length;
    if (storedChecksums[t] !== checksum) {
      dirtyTables.push(t);
    }
  }

  return {
    data_version: dataVersion,
    synced_data_version: syncedVersion,
    last_mutation_at: lastMutationAt,
    last_cloud_sync_at: lastCloudSyncAt,
    company_name: companyName,
    table_count: SYNC_TABLES.length,
    total_records: totalRecords,
    table_counts: tableCounts,
    table_checksums: tableChecksums,
    dirty_tables: dirtyTables,
    has_unsynced_changes: dirtyTables.length > 0,
  };
}

export function exportSyncTablesLocal(selected?: string[]) {
  const target = selected && selected.length > 0
    ? selected.filter((t) => SYNC_TABLE_SET.has(t))
    : [...SYNC_TABLES];
  const dataVersion = Math.max(0, Number(getMetaSetting(META_KEYS.version)) || 0);
  const companyName = getMetaSetting('company_name') || 'Hussain Enterprise';
  return {
    data_version: dataVersion,
    company_name: companyName,
    tables: target.map((tableName) => {
      const rows = readSyncTableRows(tableName);
      return {
        tableName,
        checksum: computeRowsChecksum(rows),
        rowCount: rows.length,
        rows,
      };
    }),
  };
}

export function ackSyncChecksumsLocal(params: {
  checksums: Record<string, string>;
  synced_at?: string;
  data_version?: number;
}): { ok: boolean; last_cloud_sync_at: string } {
  const syncedAt = params.synced_at || new Date().toISOString();
  const merged = { ...getStoredChecksums() };
  for (const [k, v] of Object.entries(params.checksums || {})) {
    if (SYNC_TABLE_SET.has(k) && typeof v === 'string' && v.length <= 128) {
      merged[k] = v;
    }
  }
  transaction(() => {
    setSetting(META_KEYS.checksums, JSON.stringify(merged));
    setSetting(META_KEYS.lastCloudSync, syncedAt);
    if (typeof params.data_version === 'number' && Number.isFinite(params.data_version) && params.data_version >= 0) {
      setSetting(META_KEYS.syncedVersion, String(Math.floor(params.data_version)));
    }
  });
  return { ok: true, last_cloud_sync_at: syncedAt };
}

export function importSyncTablesLocal(params: {
  tables: Record<string, Record<string, unknown>[]>;
  data_version?: number;
  synced_at?: string;
}): { ok: boolean; restored_tables: number; restored_rows: number; last_cloud_sync_at: string } {
  const database = requireDb();
  const syncedAt = params.synced_at || new Date().toISOString();
  const preservedSettings = all<{ key: string; value: string }>(
    `SELECT key, value FROM settings WHERE key LIKE 'firebase_%'`,
  );

  let restoredTables = 0;
  let restoredRows = 0;
  const restoredChecksums: Record<string, string> = {};

  database.exec('PRAGMA foreign_keys = OFF;');
  try {
    transaction(() => {
      for (const tableName of SYNC_TABLES) {
        const rows = params.tables[tableName];
        if (!Array.isArray(rows)) continue;

        const validCols = new Set(
          all<{ name: string }>(`PRAGMA table_info(${tableName})`).map((c) => c.name),
        );
        if (validCols.size === 0) continue;

        if (tableName === 'settings') {
          run(`DELETE FROM settings WHERE key NOT LIKE 'firebase_%'`);
        } else {
          run(`DELETE FROM ${tableName}`);
        }

        let maxId = 0;
        const cleanRows: Record<string, string | number | boolean | null>[] = [];

        for (const rawRow of rows) {
          if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) continue;
          const record = rawRow as Record<string, unknown>;
          if (tableName === 'settings' && String(record.key || '').startsWith(INTERNAL_SETTING_PREFIX)) {
            continue;
          }
          const cols = Object.keys(record).filter((k) => validCols.has(k));
          if (cols.length === 0) continue;

          const placeholders = cols.map(() => '?').join(',');
          const values = cols.map((c) => record[c]);
          run(`INSERT INTO ${tableName} (${cols.join(',')}) VALUES (${placeholders})`, ...values);

          if (typeof record.id === 'number' && Number.isFinite(record.id) && record.id > maxId) {
            maxId = record.id;
          }
          const cleanObj: Record<string, string | number | boolean | null> = {};
          for (const c of cols) cleanObj[c] = sanitizeValue(record[c]);
          cleanRows.push(cleanObj);
          restoredRows += 1;
        }

        if (validCols.has('id') && maxId > 0) {
          try {
            const seqRow = get<{ seq: number }>('SELECT seq FROM sqlite_sequence WHERE name = ?', tableName);
            if (seqRow) {
              run('UPDATE sqlite_sequence SET seq = MAX(seq, ?) WHERE name = ?', maxId, tableName);
            } else {
              run('INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)', tableName, maxId);
            }
          } catch { /* ignore */ }
        }

        restoredChecksums[tableName] = computeRowsChecksum(cleanRows);
        restoredTables += 1;
      }

      for (const s of preservedSettings) {
        setSetting(s.key, s.value);
      }
      const nextChecksums = { ...getStoredChecksums(), ...restoredChecksums };
      setSetting(META_KEYS.checksums, JSON.stringify(nextChecksums));
      setSetting(META_KEYS.lastCloudSync, syncedAt);
      if (typeof params.data_version === 'number' && Number.isFinite(params.data_version) && params.data_version >= 0) {
        setSetting(META_KEYS.version, String(Math.floor(params.data_version)));
        setSetting(META_KEYS.syncedVersion, String(Math.floor(params.data_version)));
      }
    });
  } finally {
    database.exec('PRAGMA foreign_keys = ON;');
  }

  return { ok: true, restored_tables: restoredTables, restored_rows: restoredRows, last_cloud_sync_at: syncedAt };
}
