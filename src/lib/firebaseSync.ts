import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import { apiFetch } from './api';
import { handleFirestoreError, OperationType } from './firestoreErrors';

export const WORKSPACE_ID = 'main';
const SCHEMA_VERSION = 1;
const CHUNK_SIZE = 150; // Strictly matches firestore.rules <= 150 rows/chunk guard

export interface LocalSyncStatus {
  data_version: number;
  synced_data_version: number;
  last_mutation_at: string | null;
  last_cloud_sync_at: string | null;
  company_name: string;
  table_count: number;
  total_records: number;
  table_counts: Record<string, number>;
  table_checksums: Record<string, string>;
  dirty_tables: string[];
  has_unsynced_changes: boolean;
}

export interface CloudWorkspaceMeta {
  ownerId: string;
  companyName: string;
  schemaVersion: number;
  dataVersion: number;
  tableCount: number;
  totalRecords: number;
  syncedByEmail: string;
  updatedAt?: { toDate?: () => Date } | null;
}

export interface ExportedTable {
  tableName: string;
  checksum: string;
  rowCount: number;
  rows: Record<string, string | number | boolean | null>[];
}

interface ExportResponse {
  data_version: number;
  company_name: string;
  tables: ExportedTable[];
}

export function getCloudUpdatedAtMs(meta: CloudWorkspaceMeta | null | undefined): number {
  if (!meta?.updatedAt) return 0;
  try {
    if (typeof meta.updatedAt.toDate === 'function') {
      return meta.updatedAt.toDate().getTime();
    }
    const maybeSeconds = (meta.updatedAt as unknown as { seconds?: number }).seconds;
    if (typeof maybeSeconds === 'number') return maybeSeconds * 1000;
  } catch { /* ignore */ }
  return 0;
}

export async function getCloudWorkspaceMeta(): Promise<CloudWorkspaceMeta | null> {
  const path = `erp_workspaces/${WORKSPACE_ID}`;
  try {
    const snap = await getDoc(doc(db, 'erp_workspaces', WORKSPACE_ID));
    if (!snap.exists()) return null;
    return snap.data() as CloudWorkspaceMeta;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function fetchLocalSyncStatus(): Promise<LocalSyncStatus> {
  return apiFetch<LocalSyncStatus>('/api/sync/status');
}

function sanitizeRowForFirestore(row: Record<string, unknown>): Record<string, string | number | boolean | null> {
  const clean: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === undefined || v === null) {
      clean[k] = null;
    } else if (typeof v === 'string') {
      clean[k] = v;
    } else if (typeof v === 'boolean') {
      clean[k] = v;
    } else if (typeof v === 'number') {
      clean[k] = Number.isFinite(v) ? v : 0;
    } else {
      clean[k] = String(v);
    }
  }
  return clean;
}

export async function pushToFirebase(params: {
  user: User;
  onlyDirty?: boolean;
  onProgress?: (msg: string) => void;
}): Promise<{
  syncedTables: number;
  skippedTables: number;
  totalRecords: number;
  dataVersion: number;
  syncedAt: string;
}> {
  const { user, onlyDirty = true, onProgress } = params;
  const email = user.email || '';
  if (!email || !user.emailVerified) {
    throw new Error('A verified Google account is required for Firebase cloud sync.');
  }

  onProgress?.('Checking local ERP changes...');
  const localStatus = await fetchLocalSyncStatus();

  // Check or initialize workspace doc first (required by Master Gate in firestore.rules)
  const wsRef = doc(db, 'erp_workspaces', WORKSPACE_ID);
  const wsPath = `erp_workspaces/${WORKSPACE_ID}`;
  let workspaceOwnerId = user.uid;
  let wsExists = false;

  try {
    const existingWs = await getDoc(wsRef);
    if (existingWs.exists()) {
      wsExists = true;
      const data = existingWs.data() as CloudWorkspaceMeta;
      workspaceOwnerId = data.ownerId || user.uid;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, wsPath);
  }

  if (!wsExists) {
    try {
      await setDoc(wsRef, {
        ownerId: user.uid,
        companyName: (localStatus.company_name || 'Hussain Enterprise').slice(0, 150),
        schemaVersion: SCHEMA_VERSION,
        dataVersion: Math.max(0, Math.floor(localStatus.data_version)),
        tableCount: localStatus.table_count,
        totalRecords: localStatus.total_records,
        syncedByEmail: email.slice(0, 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, wsPath);
    }
  }

  // Decide which tables to export & compare against existing cloud manifests
  const targetTables =
    onlyDirty && wsExists && localStatus.dirty_tables.length > 0
      ? localStatus.dirty_tables
      : onlyDirty && wsExists && localStatus.dirty_tables.length === 0
        ? []
        : Object.keys(localStatus.table_counts);

  if (targetTables.length === 0) {
    return {
      syncedTables: 0,
      skippedTables: localStatus.table_count,
      totalRecords: localStatus.total_records,
      dataVersion: localStatus.data_version,
      syncedAt: localStatus.last_cloud_sync_at || new Date().toISOString(),
    };
  }

  onProgress?.(`Exporting ${targetTables.length} changed table(s)...`);
  const exported = await apiFetch<ExportResponse>('/api/sync/export', {
    params: targetTables.length < localStatus.table_count ? { tables: targetTables.join(',') } : undefined,
  });

  const ackChecksums: Record<string, string> = {};
  let syncedTables = 0;
  let skippedTables = 0;
  let completed = 0;
  const total = exported.tables.length;

  // Fetch all table manifests in parallel
  const manifests = await Promise.all(
    exported.tables.map(async (tbl) => {
      const manifestPath = `${wsPath}/tables/${tbl.tableName}`;
      const manifestRef = doc(db, 'erp_workspaces', WORKSPACE_ID, 'tables', tbl.tableName);
      let prevManifest: { checksum?: string; chunkCount?: number } | null = null;
      try {
        const mSnap = await getDoc(manifestRef);
        if (mSnap.exists()) {
          prevManifest = mSnap.data() as { checksum?: string; chunkCount?: number };
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, manifestPath);
      }
      return { tbl, manifestPath, manifestRef, prevManifest };
    }),
  );

  // Write changed tables in parallel batches
  const WRITE_BATCH = 6;
  for (let start = 0; start < manifests.length; start += WRITE_BATCH) {
    const batch = manifests.slice(start, start + WRITE_BATCH);
    await Promise.all(
      batch.map(async ({ tbl, manifestPath, manifestRef, prevManifest }) => {
        if (prevManifest && prevManifest.checksum === tbl.checksum && onlyDirty) {
          ackChecksums[tbl.tableName] = tbl.checksum;
          skippedTables += 1;
          completed += 1;
          return;
        }

        const chunks: Record<string, string | number | boolean | null>[][] = [];
        for (let i = 0; i < tbl.rows.length; i += CHUNK_SIZE) {
          chunks.push(tbl.rows.slice(i, i + CHUNK_SIZE).map(sanitizeRowForFirestore));
        }

        const prevChunkCount = Math.max(0, Number(prevManifest?.chunkCount) || 0);

        await Promise.all([
          ...chunks.map(async (chunkRows, ci) => {
            const chunkId = `chunk_${ci}`;
            const chunkPath = `${manifestPath}/chunks/${chunkId}`;
            const chunkRef = doc(db, 'erp_workspaces', WORKSPACE_ID, 'tables', tbl.tableName, 'chunks', chunkId);
            try {
              if (ci < prevChunkCount) {
                await updateDoc(chunkRef, {
                  rowCount: chunkRows.length,
                  rows: chunkRows,
                  updatedAt: serverTimestamp(),
                });
              } else {
                await setDoc(chunkRef, {
                  ownerId: workspaceOwnerId,
                  workspaceId: WORKSPACE_ID,
                  tableName: tbl.tableName,
                  chunkIndex: ci,
                  rowCount: chunkRows.length,
                  rows: chunkRows,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              }
            } catch (err) {
              handleFirestoreError(err, ci < prevChunkCount ? OperationType.UPDATE : OperationType.CREATE, chunkPath);
            }
          }),
          ...Array.from({ length: Math.max(0, prevChunkCount - chunks.length) }, async (_, offset) => {
            const ci = chunks.length + offset;
            const chunkId = `chunk_${ci}`;
            const chunkPath = `${manifestPath}/chunks/${chunkId}`;
            try {
              await deleteDoc(doc(db, 'erp_workspaces', WORKSPACE_ID, 'tables', tbl.tableName, 'chunks', chunkId));
            } catch (err) {
              handleFirestoreError(err, OperationType.DELETE, chunkPath);
            }
          }),
        ]);

        try {
          if (prevManifest) {
            await updateDoc(manifestRef, {
              chunkCount: chunks.length,
              rowCount: tbl.rowCount,
              checksum: tbl.checksum,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(manifestRef, {
              ownerId: workspaceOwnerId,
              workspaceId: WORKSPACE_ID,
              tableName: tbl.tableName,
              chunkCount: chunks.length,
              rowCount: tbl.rowCount,
              checksum: tbl.checksum,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, prevManifest ? OperationType.UPDATE : OperationType.CREATE, manifestPath);
        }

        ackChecksums[tbl.tableName] = tbl.checksum;
        syncedTables += 1;
        completed += 1;
        onProgress?.(`Syncing cloud data (${completed}/${total})...`);
      }),
    );
  }

  // Update workspace metadata doc with latest counts and version
  try {
    await updateDoc(wsRef, {
      companyName: (localStatus.company_name || 'Hussain Enterprise').slice(0, 150),
      schemaVersion: SCHEMA_VERSION,
      dataVersion: Math.max(0, Math.floor(localStatus.data_version)),
      tableCount: localStatus.table_count,
      totalRecords: localStatus.total_records,
      syncedByEmail: email.slice(0, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, wsPath);
  }

  const syncedAt = new Date().toISOString();
  await apiFetch('/api/sync/ack', {
    method: 'POST',
    body: {
      checksums: ackChecksums,
      synced_at: syncedAt,
      data_version: localStatus.data_version,
    },
  });

  return {
    syncedTables,
    skippedTables,
    totalRecords: localStatus.total_records,
    dataVersion: localStatus.data_version,
    syncedAt,
  };
}

export async function restoreFromFirebase(params: {
  existingMeta?: CloudWorkspaceMeta | null;
  onProgress?: (msg: string) => void;
}): Promise<{
  restored: boolean;
  reason?: string;
  restoredTables?: number;
  restoredRows?: number;
  dataVersion?: number;
  cloudUpdatedAtMs?: number;
  syncedAt?: string;
}> {
  const { existingMeta, onProgress } = params;
  onProgress?.('Checking Firebase cloud backup...');

  const wsMeta = existingMeta !== undefined ? existingMeta : await getCloudWorkspaceMeta();
  if (!wsMeta) {
    return { restored: false, reason: 'empty_cloud' };
  }

  const tablesPath = `erp_workspaces/${WORKSPACE_ID}/tables`;
  let tableDocs;
  try {
    const snap = await getDocs(query(collection(db, 'erp_workspaces', WORKSPACE_ID, 'tables'), limit(100)));
    tableDocs = snap.docs;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, tablesPath);
  }

  if (tableDocs.length === 0) {
    return { restored: false, reason: 'empty_cloud' };
  }

  const tablesPayload: Record<string, Record<string, unknown>[]> = {};
  const nonEmptyDocs: Array<{ tableName: string; chunkCount: number }> = [];

  for (const tDoc of tableDocs) {
    const tData = tDoc.data() as { tableName?: string; chunkCount?: number; rowCount?: number };
    const tableName = tData.tableName || tDoc.id;
    const chunkCount = Number(tData.chunkCount ?? -1);
    const rowCount = Number(tData.rowCount ?? -1);
    // Skip empty tables completely — saves Firestore reads AND load time
    if (chunkCount === 0 || rowCount === 0) {
      tablesPayload[tableName] = [];
    } else {
      nonEmptyDocs.push({ tableName, chunkCount });
    }
  }

  let doneCount = 0;
  const totalToFetch = nonEmptyDocs.length;
  if (totalToFetch > 0) {
    onProgress?.(`Loading cloud data (0/${totalToFetch})...`);
  }

  // Fetch all non-empty table chunk collections in parallel over HTTP/2
  await Promise.all(
    nonEmptyDocs.map(async ({ tableName }) => {
      const chunksPath = `${tablesPath}/${tableName}/chunks`;
      let chunkDocs;
      try {
        const cSnap = await getDocs(
          query(collection(db, 'erp_workspaces', WORKSPACE_ID, 'tables', tableName, 'chunks'), limit(200)),
        );
        chunkDocs = cSnap.docs
          .map((d) => d.data() as { chunkIndex: number; rows: Record<string, unknown>[] })
          .sort((a, b) => (a.chunkIndex || 0) - (b.chunkIndex || 0));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, chunksPath);
      }

      const rows: Record<string, unknown>[] = [];
      for (const ch of chunkDocs) {
        if (Array.isArray(ch.rows)) {
          rows.push(...ch.rows);
        }
      }
      tablesPayload[tableName] = rows;
      doneCount += 1;
      onProgress?.(`Loading cloud data (${doneCount}/${totalToFetch})...`);
    }),
  );

  onProgress?.('Opening ERP workspace...');
  const cloudUpdatedAtMs = getCloudUpdatedAtMs(wsMeta);
  const syncedAt = cloudUpdatedAtMs ? new Date(cloudUpdatedAtMs).toISOString() : new Date().toISOString();
  const res = await apiFetch<{
    ok: boolean;
    restored_tables: number;
    restored_rows: number;
  }>('/api/sync/import', {
    method: 'POST',
    body: {
      tables: tablesPayload,
      data_version: wsMeta.dataVersion,
      synced_at: syncedAt,
    },
  });

  return {
    restored: true,
    restoredTables: res.restored_tables,
    restoredRows: res.restored_rows,
    dataVersion: wsMeta.dataVersion,
    cloudUpdatedAtMs,
    syncedAt,
  };
}
