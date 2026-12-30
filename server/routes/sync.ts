import crypto from 'node:crypto';
import { Router } from 'express';
import { all, db, get, run, setSetting, transaction } from '../db.ts';
import { logAudit, requireAuth, requirePermission } from '../security.ts';

/**
 * Allowlisted ERP business tables synced to Firebase Firestore.
 * Strictly excludes `users` (password_hash), `sessions` (auth tokens), and `uploads` (binary files).
 */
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

function sanitizeValue(val: unknown): string | number | boolean | null {
  if (val === undefined || val === null) return null;
  if (typeof val === 'string' || typeof val === 'boolean') return val;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val instanceof Uint8Array) return null;
  return String(val);
}

function readTableRows(tableName: string): Record<string, string | number | boolean | null>[] {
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

function computeChecksum(rows: Record<string, unknown>[]): string {
  const hash = crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  return hash.slice(0, 32);
}

function getSettingVal(key: string): string {
  const row = get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return row?.value ?? '';
}

function getStoredChecksums(): Record<string, string> {
  try {
    const raw = getSettingVal(META_KEYS.checksums);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
  } catch { /* ignore malformed meta */ }
  return {};
}

export function markSyncMutation(): void {
  try {
    const current = Math.max(0, Number(getSettingVal(META_KEYS.version)) || 0);
    setSetting(META_KEYS.version, String(current + 1));
    setSetting(META_KEYS.lastMutation, new Date().toISOString());
  } catch {
    // Non-fatal bookkeeping error
  }
}

function buildStatusSnapshot() {
  const dataVersion = Math.max(0, Number(getSettingVal(META_KEYS.version)) || 0);
  const syncedVersion = Math.max(0, Number(getSettingVal(META_KEYS.syncedVersion)) || 0);
  const lastMutationAt = getSettingVal(META_KEYS.lastMutation) || null;
  const lastCloudSyncAt = getSettingVal(META_KEYS.lastCloudSync) || null;
  const companyName = getSettingVal('company_name') || 'Hussain Enterprise';
  const storedChecksums = getStoredChecksums();

  const tableCounts: Record<string, number> = {};
  const tableChecksums: Record<string, string> = {};
  const dirtyTables: string[] = [];
  let totalRecords = 0;

  for (const t of SYNC_TABLES) {
    const rows = readTableRows(t);
    const checksum = computeChecksum(rows);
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

export const syncRouter = Router();
syncRouter.use(requireAuth);

syncRouter.get('/sync/status', (_req, res) => {
  res.json(buildStatusSnapshot());
});

syncRouter.get('/sync/export', requirePermission('settings', 'view'), (req, res) => {
  const requestedRaw = String(req.query.tables || '').trim();
  let selectedTables: string[];
  if (requestedRaw) {
    selectedTables = requestedRaw
      .split(',')
      .map((s) => s.trim())
      .filter((t) => SYNC_TABLE_SET.has(t));
  } else {
    selectedTables = [...SYNC_TABLES];
  }

  const dataVersion = Math.max(0, Number(getSettingVal(META_KEYS.version)) || 0);
  const companyName = getSettingVal('company_name') || 'Hussain Enterprise';

  const tables = selectedTables.map((tableName) => {
    const rows = readTableRows(tableName);
    return {
      tableName,
      checksum: computeChecksum(rows),
      rowCount: rows.length,
      rows,
    };
  });

  res.json({
    data_version: dataVersion,
    company_name: companyName,
    tables,
  });
});

syncRouter.post('/sync/ack', requirePermission('settings', 'view'), (req, res) => {
  const incomingChecksums = req.body?.checksums;
  const syncedAt = typeof req.body?.synced_at === 'string' && req.body.synced_at.length <= 40
    ? req.body.synced_at
    : new Date().toISOString();
  const dataVersion = Number(req.body?.data_version);

  const merged = { ...getStoredChecksums() };
  if (incomingChecksums && typeof incomingChecksums === 'object' && !Array.isArray(incomingChecksums)) {
    for (const [k, v] of Object.entries(incomingChecksums as Record<string, unknown>)) {
      if (SYNC_TABLE_SET.has(k) && typeof v === 'string' && v.length <= 64) {
        merged[k] = v;
      }
    }
  }

  transaction(() => {
    setSetting(META_KEYS.checksums, JSON.stringify(merged));
    setSetting(META_KEYS.lastCloudSync, syncedAt);
    if (Number.isFinite(dataVersion) && dataVersion >= 0) {
      setSetting(META_KEYS.syncedVersion, String(Math.floor(dataVersion)));
    }
  });

  res.json({ ok: true, last_cloud_sync_at: syncedAt });
});

syncRouter.post('/sync/import', requirePermission('settings', 'edit'), (req, res) => {
  const tablesPayload = req.body?.tables;
  if (!tablesPayload || typeof tablesPayload !== 'object' || Array.isArray(tablesPayload)) {
    res.status(400).json({ error: 'Invalid cloud restore payload.' });
    return;
  }

  const incomingVersion = Number(req.body?.data_version);
  const syncedAt = typeof req.body?.synced_at === 'string' && req.body.synced_at.length <= 40
    ? req.body.synced_at
    : new Date().toISOString();

  // Preserve internal firebase_* bookkeeping keys in settings during restore
  const preservedSettings = all<{ key: string; value: string }>(
    `SELECT key, value FROM settings WHERE key LIKE 'firebase_%'`,
  );

  let restoredTables = 0;
  let restoredRows = 0;
  const restoredChecksums: Record<string, string> = {};

  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    transaction(() => {
      for (const tableName of SYNC_TABLES) {
        const rows = (tablesPayload as Record<string, unknown>)[tableName];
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
          const values = cols.map((c) => {
            const v = record[c];
            if (typeof v === 'boolean') return v ? 1 : 0;
            if (v === undefined || v === null) return null;
            return v as string | number;
          });
          run(`INSERT INTO ${tableName} (${cols.join(',')}) VALUES (${placeholders})`, ...values);

          if (typeof record.id === 'number' && Number.isFinite(record.id) && record.id > maxId) {
            maxId = record.id;
          }
          const cleanObj: Record<string, string | number | boolean | null> = {};
          for (const c of cols) cleanObj[c] = sanitizeValue(record[c]);
          cleanRows.push(cleanObj);
          restoredRows += 1;
        }

        // Keep SQLite AUTOINCREMENT sequence ahead of restored IDs
        if (validCols.has('id') && maxId > 0) {
          try {
            const seqRow = get<{ seq: number }>('SELECT seq FROM sqlite_sequence WHERE name = ?', tableName);
            if (seqRow) {
              run('UPDATE sqlite_sequence SET seq = MAX(seq, ?) WHERE name = ?', maxId, tableName);
            } else {
              run('INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)', tableName, maxId);
            }
          } catch { /* ignore if table has no AUTOINCREMENT */ }
        }

        restoredChecksums[tableName] = computeChecksum(cleanRows);
        restoredTables += 1;
      }

      // Re-apply preserved firebase_* keys
      for (const s of preservedSettings) {
        setSetting(s.key, s.value);
      }
      const nextChecksums = { ...getStoredChecksums(), ...restoredChecksums };
      setSetting(META_KEYS.checksums, JSON.stringify(nextChecksums));
      setSetting(META_KEYS.lastCloudSync, syncedAt);
      if (Number.isFinite(incomingVersion) && incomingVersion >= 0) {
        setSetting(META_KEYS.version, String(Math.floor(incomingVersion)));
        setSetting(META_KEYS.syncedVersion, String(Math.floor(incomingVersion)));
      }
    });
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }

  logAudit({
    user: req.user,
    module: 'settings',
    action: 'restore',
    summary: `Restored ${restoredRows} records across ${restoredTables} tables from Firebase Cloud`,
  });

  res.json({
    ok: true,
    restored_tables: restoredTables,
    restored_rows: restoredRows,
    last_cloud_sync_at: syncedAt,
  });
});
