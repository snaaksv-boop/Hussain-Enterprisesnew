import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db, FIREBASE_DATABASE_ID, FIREBASE_PROJECT_ID, googleProvider } from '../firebase';
import { onApiMutation } from '../lib/api';
import {
  fetchLocalSyncStatus,
  getCloudWorkspaceMeta,
  pushToFirebase,
  restoreFromFirebase,
  WORKSPACE_ID,
  type CloudWorkspaceMeta,
  type LocalSyncStatus,
} from '../lib/firebaseSync';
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
  erpAuthenticated: boolean;
  onDataRestored: () => void;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
  children: React.ReactNode;
}

export const FirebaseSyncProvider: React.FC<ProviderProps> = ({
  erpAuthenticated,
  onDataRestored,
  toast,
  children,
}) => {
  const [authReady, setAuthReady] = useState(false);
  const [fbUser, setFbUser] = useState<User | null>(null);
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
  const debounceTimerRef = useRef<number | null>(null);
  const autoCheckedKeyRef = useRef<string | null>(null);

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

  // Track Firebase Auth readiness
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFbUser(u);
      setAuthReady(true);
      if (!u) {
        setCloudMeta(null);
        autoCheckedKeyRef.current = null;
      }
    });
    return unsub;
  }, []);

  const refreshStatus = useCallback(async () => {
    if (!erpAuthenticated) return;
    try {
      const st = await fetchLocalSyncStatus();
      setLocalStatus(st);
    } catch { /* ignore */ }
  }, [erpAuthenticated]);

  useEffect(() => {
    if (erpAuthenticated) {
      void refreshStatus();
    } else {
      setLocalStatus(null);
    }
  }, [erpAuthenticated, refreshStatus]);

  // Single lightweight listener on workspace metadata doc (gated on auth + ERP login)
  const fbUid = fbUser?.uid ?? null;
  const fbVerified = fbUser?.emailVerified ?? false;
  useEffect(() => {
    if (!authReady || !fbUid || !fbVerified || !erpAuthenticated) return;
    const wsPath = `erp_workspaces/${WORKSPACE_ID}`;
    const wsRef = doc(db, 'erp_workspaces', WORKSPACE_ID);
    const unsub = onSnapshot(
      wsRef,
      (snap) => {
        if (snap.exists()) {
          setCloudMeta(snap.data() as CloudWorkspaceMeta);
        } else {
          setCloudMeta(null);
        }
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
  }, [authReady, fbUid, fbVerified, erpAuthenticated, handleSyncError]);

  const syncNow = useCallback(
    async (fullSync = false) => {
      if (!fbUser) {
        toast('info', 'Please connect your Google account first.');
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
          toast('success', `Synced ${res.syncedTables} table(s) (${res.totalRecords} records) to Firebase.`);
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
      toast('info', 'Please connect your Google account first.');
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

  // Smart auto-reconcile once per session when Google account + ERP login are both active:
  // - If cloud is newer or local DB is fresh (data_version === 0), restore saved cloud data automatically.
  // - If cloud is empty, push current ERP data once so nothing is lost on future updates.
  // - If local has newer unsynced mutations, push only the dirty tables.
  useEffect(() => {
    if (!authReady || !fbUser || !fbUser.emailVerified || !erpAuthenticated) return;
    const key = `${fbUser.uid}:ready`;
    if (autoCheckedKeyRef.current === key) return;
    autoCheckedKeyRef.current = key;

    void (async () => {
      if (syncingRef.current) return;
      syncingRef.current = true;
      setSyncing(true);
      setLastError(null);
      try {
        setProgress('Checking cloud backup...');
        const [localSt, meta] = await Promise.all([
          fetchLocalSyncStatus(),
          getCloudWorkspaceMeta(),
        ]);
        setLocalStatus(localSt);
        setCloudMeta(meta);

        if (!meta) {
          const pushRes = await pushToFirebase({
            user: fbUser,
            onlyDirty: false,
            onProgress: setProgress,
          });
          await refreshStatus();
          toast('success', `Initial backup saved to Firebase (${pushRes.totalRecords} records).`);
        } else {
          const localFresh = !localSt.last_cloud_sync_at || localSt.data_version === 0;
          if (meta.dataVersion > localSt.synced_data_version && (localFresh || localSt.data_version <= meta.dataVersion)) {
            const restRes = await restoreFromFirebase({ onProgress: setProgress });
            if (restRes.restored) {
              await refreshStatus();
              onDataRestored();
              toast('success', `Loaded ${restRes.restoredRows} saved records from Firebase Cloud.`);
            }
          } else if (localSt.has_unsynced_changes && autoSync) {
            await pushToFirebase({
              user: fbUser,
              onlyDirty: true,
              onProgress: setProgress,
            });
            await refreshStatus();
          }
        }
      } catch (err) {
        handleSyncError(err, true);
      } finally {
        syncingRef.current = false;
        setSyncing(false);
        setProgress('');
      }
    })();
  }, [authReady, fbUser, erpAuthenticated, autoSync, handleSyncError, onDataRestored, refreshStatus, toast]);

  // Debounced auto-sync whenever the user creates/updates/deletes ERP records
  useEffect(() => {
    if (!erpAuthenticated || !fbUser || !fbUser.emailVerified || !autoSync) return;
    const unsub = onApiMutation(() => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        if (syncingRef.current || !auth.currentUser) return;
        syncingRef.current = true;
        setSyncing(true);
        setProgress('Auto-syncing changes...');
        void pushToFirebase({
          user: auth.currentUser,
          onlyDirty: true,
        })
          .then(() => refreshStatus())
          .catch((err) => handleSyncError(err, true))
          .finally(() => {
            syncingRef.current = false;
            setSyncing(false);
            setProgress('');
          });
      }, 2500);
    });
    return () => {
      unsub();
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, [erpAuthenticated, fbUser, autoSync, handleSyncError, refreshStatus]);

  const connectGoogle = useCallback(async () => {
    setLastError(null);
    setQuotaExceeded(false);
    try {
      await signInWithPopup(auth, googleProvider);
      toast('success', 'Connected to Firebase with Google.');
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
      toast('info', 'Disconnected from Firebase Google account.');
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Failed to disconnect.');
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
