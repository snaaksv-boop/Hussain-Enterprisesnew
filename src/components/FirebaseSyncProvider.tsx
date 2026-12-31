import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db, FIREBASE_DATABASE_ID, FIREBASE_PROJECT_ID, googleProvider } from '../firebase';
import { onApiMutation } from '../lib/api';
import {
  fetchLocalSyncStatus,
  getCloudUpdatedAtMs,
  getCloudWorkspaceMeta,
  pushToFirebase,
  restoreFromFirebase,
  WORKSPACE_ID,
  type CloudWorkspaceMeta,
  type LocalSyncStatus,
} from '../lib/firebaseSync';
import { exportEngineSnapshot } from '../engine/localDispatcher';
import { writeCachedErpSnapshot } from '../lib/erpCache';
import {
  getQuotaHelpUrl,
  handleFirestoreError,
  isQuotaExceededError,
  OperationType,
} from '../lib/firestoreErrors';

interface FirebaseSyncContextValue {
  authReady: boolean;
  fbUser: User | null;
  cloudMeta: CloudWorkspaceMeta | null;
  localStatus: LocalSyncStatus | null;
  syncing: boolean;
  progress: string;
  autoSync: boolean;
  lastError: string | null;
  quotaExceeded: boolean;
  quotaHelpUrl: string;
  projectId: string;
  databaseId: string;
  setAutoSync: (enabled: boolean) => void;
  connectGoogle: () => Promise<void>;
  disconnectGoogle: () => Promise<void>;
  syncNow: (fullSync?: boolean) => Promise<void>;
  restoreNow: () => Promise<void>;
  refreshStatus: () => Promise<void>;
}

const FirebaseSyncContext = createContext<FirebaseSyncContextValue | null>(null);

export function useFirebaseSync(): FirebaseSyncContextValue {
  const ctx = useContext(FirebaseSyncContext);
  if (!ctx) throw new Error('useFirebaseSync must be used inside FirebaseSyncProvider');
  return ctx;
}

interface ProviderProps {
  fbUser: User | null;
  authReady: boolean;
  erpReady: boolean;
  onDataRestored: () => void;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
  children: React.ReactNode;
}

export const FirebaseSyncProvider: React.FC<ProviderProps> = ({
  fbUser,
  authReady,
  erpReady,
  onDataRestored,
  toast,
  children,
}) => {
  const [cloudMeta, setCloudMeta] = useState<CloudWorkspaceMeta | null>(null);
  const [localStatus, setLocalStatus] = useState<LocalSyncStatus | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [progress, setProgress] = useState('');
  const [lastError, setLastError] = useState<string | null>(null);
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  const [autoSync, setAutoSyncState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('he_fb_autosync');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  const setAutoSync = useCallback((enabled: boolean) => {
    setAutoSyncState(enabled);
    try {
      localStorage.setItem('he_fb_autosync', enabled ? '1' : '0');
    } catch { /* ignore */ }
  }, []);

  const syncingRef = useRef(false);
  const pendingFlushRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);

  const handleSyncError = useCallback(
    (err: unknown, silent = false) => {
      const quota = isQuotaExceededError(err);
      setQuotaExceeded(quota);
      const rawMsg = err instanceof Error ? err.message : String(err);
      let friendly = rawMsg;
      if (quota) {
        friendly = 'Firebase daily free quota exceeded. Quota resets tomorrow at midnight Pacific time.';
      } else if (rawMsg.includes('permission-denied') || rawMsg.includes('Missing or insufficient permissions')) {
        friendly = 'Access denied. Please sign in with the authorized Google account for Hussain Enterprises.';
      }
      setLastError(friendly);
      if (!silent) toast('error', friendly);
    },
    [toast],
  );

  const refreshStatus = useCallback(async () => {
    if (!erpReady) return;
    try {
      const st = await fetchLocalSyncStatus();
      setLocalStatus(st);
    } catch { /* ignore */ }
  }, [erpReady]);

  useEffect(() => {
    if (erpReady) {
      void refreshStatus();
    } else {
      setLocalStatus(null);
      setCloudMeta(null);
    }
  }, [erpReady, refreshStatus]);

  // Single lightweight listener on workspace metadata doc
  const fbUid = fbUser?.uid ?? null;
  const fbVerified = fbUser?.emailVerified ?? false;
  useEffect(() => {
    if (!authReady || !fbUid || !fbVerified || !erpReady) return;
    const wsPath = `erp_workspaces/${WORKSPACE_ID}`;
    const wsRef = doc(db, 'erp_workspaces', WORKSPACE_ID);
    const unsub = onSnapshot(
      wsRef,
      (snap) => {
        setCloudMeta(snap.exists() ? (snap.data() as CloudWorkspaceMeta) : null);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, wsPath);
        } catch (wrapped) {
          handleSyncError(wrapped, true);
        }
      },
    );
    return unsub;
  }, [authReady, fbUid, fbVerified, erpReady, handleSyncError]);

  const flushDirtyNow = useCallback(
    async (silent = true) => {
      const activeUser = auth.currentUser;
      if (!activeUser || !activeUser.emailVerified || !erpReady) return;
      if (syncingRef.current) {
        pendingFlushRef.current = true;
        return;
      }
      syncingRef.current = true;
      setSyncing(true);
      setProgress('Saving to Firebase...');
      try {
        const res = await pushToFirebase({ user: activeUser, onlyDirty: true });
        await refreshStatus();
        if (res.syncedTables > 0) {
          const [freshMeta, bytes] = [await getCloudWorkspaceMeta(), exportEngineSnapshot()];
          if (bytes) {
            await writeCachedErpSnapshot({
              bytes,
              uid: activeUser.uid,
              email: activeUser.email || '',
              dataVersion: res.dataVersion,
              cloudUpdatedAtMs: getCloudUpdatedAtMs(freshMeta),
              syncedAt: res.syncedAt,
              savedAtMs: Date.now(),
            });
          }
        }
        setLastError(null);
        setQuotaExceeded(false);
      } catch (err) {
        handleSyncError(err, silent);
      } finally {
        syncingRef.current = false;
        setSyncing(false);
        setProgress('');
        if (pendingFlushRef.current) {
          pendingFlushRef.current = false;
          void flushDirtyNow(true);
        }
      }
    },
    [erpReady, handleSyncError, refreshStatus],
  );

  const syncNow = useCallback(
    async (fullSync = false) => {
      if (!fbUser) {
        toast('info', 'Please sign in with Google first.');
        return;
      }
      if (syncingRef.current) return;
      syncingRef.current = true;
      setSyncing(true);
      setLastError(null);
      try {
        const res = await pushToFirebase({
          user: fbUser,
          onlyDirty: !fullSync,
          onProgress: setProgress,
        });
        await refreshStatus();
        if (res.syncedTables === 0) {
          toast('info', 'Already up to date with Firebase Cloud.');
        } else {
          const [freshMeta, bytes] = [await getCloudWorkspaceMeta(), exportEngineSnapshot()];
          if (bytes) {
            await writeCachedErpSnapshot({
              bytes,
              uid: fbUser.uid,
              email: fbUser.email || '',
              dataVersion: res.dataVersion,
              cloudUpdatedAtMs: getCloudUpdatedAtMs(freshMeta),
              syncedAt: res.syncedAt,
              savedAtMs: Date.now(),
            });
          }
          toast('success', `Saved ${res.syncedTables} table(s) (${res.totalRecords} records) to Firebase.`);
        }
      } catch (err) {
        handleSyncError(err);
      } finally {
        syncingRef.current = false;
        setSyncing(false);
        setProgress('');
      }
    },
    [fbUser, handleSyncError, refreshStatus, toast],
  );

  const restoreNow = useCallback(async () => {
    if (!fbUser) {
      toast('info', 'Please sign in with Google first.');
      return;
    }
    if (syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    setLastError(null);
    try {
      const res = await restoreFromFirebase({ onProgress: setProgress });
      await refreshStatus();
      if (!res.restored) {
        toast('info', 'No cloud backup found yet. Click Sync to Cloud Now to back up your data.');
      } else {
        const bytes = exportEngineSnapshot();
        if (bytes) {
          await writeCachedErpSnapshot({
            bytes,
            uid: fbUser.uid,
            email: fbUser.email || '',
            dataVersion: res.dataVersion ?? 0,
            cloudUpdatedAtMs: res.cloudUpdatedAtMs ?? 0,
            syncedAt: res.syncedAt || new Date().toISOString(),
            savedAtMs: Date.now(),
          });
        }
        onDataRestored();
        toast('success', `Restored ${res.restoredRows} records across ${res.restoredTables} tables from Firebase.`);
      }
    } catch (err) {
      handleSyncError(err);
    } finally {
      syncingRef.current = false;
      setSyncing(false);
      setProgress('');
    }
  }, [fbUser, handleSyncError, onDataRestored, refreshStatus, toast]);

  // Debounced auto-sync on every ERP mutation (zero polling, zero keystroke writes)
  useEffect(() => {
    if (!erpReady || !fbUser || !fbUser.emailVerified || !autoSync) return;
    const unsub = onApiMutation(() => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        void flushDirtyNow(true);
      }, 1500);
    });

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (debounceTimerRef.current) {
          window.clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = null;
        }
        void flushDirtyNow(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onVisibility);
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, [erpReady, fbUser, autoSync, flushDirtyNow]);

  const connectGoogle = useCallback(async () => {
    setLastError(null);
    setQuotaExceeded(false);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('popup-closed-by-user')) {
        setLastError(msg);
        toast('error', msg);
      }
    }
  }, [toast]);

  const disconnectGoogle = useCallback(async () => {
    try {
      await signOut(auth);
      setCloudMeta(null);
      setLastError(null);
      toast('info', 'Signed out.');
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Failed to sign out.');
    }
  }, [toast]);

  return (
    <FirebaseSyncContext.Provider
      value={{
        authReady,
        fbUser,
        cloudMeta,
        localStatus,
        syncing,
        progress,
        autoSync,
        lastError,
        quotaExceeded,
        quotaHelpUrl: getQuotaHelpUrl(),
        projectId: FIREBASE_PROJECT_ID,
        databaseId: FIREBASE_DATABASE_ID,
        setAutoSync,
        connectGoogle,
        disconnectGoogle,
        syncNow,
        restoreNow,
        refreshStatus,
      }}
    >
      {children}
    </FirebaseSyncContext.Provider>
  );
};
