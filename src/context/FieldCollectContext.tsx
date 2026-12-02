import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut as firebaseSignOut } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { apiRequest, setInMemoryToken } from '../lib/api';
import {
  computePayloadHash,
  decryptJsonPayload,
  deriveVaultKey,
  encryptJsonPayload,
  generateSaltBase64,
} from '../lib/crypto';
import {
  cacheHouseholdsOffline,
  cacheSurveyOffline,
  deleteEncryptedDraft,
  enqueueSyncRecord,
  getCachedHouseholds,
  getCachedSurveys,
  getEncryptedDrafts,
  getLocalMeta,
  getSyncQueue,
  saveEncryptedDraft,
  setLocalMeta,
  updateSyncQueueRecord,
  type CachedSurveyRecord,
  type EncryptedDraftRecord,
  type SyncQueueRecord,
} from '../lib/offlineDb';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import type {
  ActivityDTO,
  AnalyticsOverviewDTO,
  AssignmentDTO,
  AuthUserDTO,
  HouseholdDTO,
  QualityFlagDTO,
  SurveyDTO,
  SurveyResponseDTO,
  SyncLogDTO,
  TeamMemberDTO,
  UserRole,
} from '../types/fieldcollect';

interface ToastMessage {
  id: number;
  type: 'success' | 'error' | 'info';
  text: string;
}

interface FieldCollectContextValue {
  authUser: AuthUserDTO | null;
  loadingAuth: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  switchDemoRole: (role: UserRole) => Promise<void>;

  // Connectivity & Offline Vault
  browserOnline: boolean;
  simulatedOffline: boolean;
  isOnline: boolean;
  toggleSimulatedOffline: () => void;
  isVaultUnlocked: boolean;
  vaultKey: CryptoKey | null;
  unlockVault: (passphrase: string) => Promise<void>;
  lockVault: () => void;

  // Server Data
  surveys: SurveyDTO[];
  households: HouseholdDTO[];
  assignments: AssignmentDTO[];
  responses: SurveyResponseDTO[];
  qualityFlags: QualityFlagDTO[];
  team: TeamMemberDTO[];
  activities: ActivityDTO[];
  syncLogs: SyncLogDTO[];
  analytics: AnalyticsOverviewDTO | null;
  loadingData: boolean;
  refreshAll: () => Promise<void>;

  // Offline Data & Sync Engine
  cachedSurveys: CachedSurveyRecord[];
  cachedHouseholds: HouseholdDTO[];
  drafts: EncryptedDraftRecord[];
  syncQueue: SyncQueueRecord[];
  lastSyncAt: string | null;
  isSyncing: boolean;
  downloadForOffline: (surveyList?: SurveyDTO[]) => Promise<void>;
  saveDraftEncrypted: (
    draftKey: string,
    surveyId: number,
    surveyTitle: string,
    householdLabel: string,
    data: unknown
  ) => Promise<void>;
  loadDraftDecrypted: <T>(draft: EncryptedDraftRecord) => Promise<T>;
  removeDraft: (draftKey: string) => Promise<void>;
  queueSubmission: (params: {
    operationType: 'response_sync' | 'household_sync';
    summaryLabel: string;
    surveyVersionNumber?: number;
    payload: unknown;
    submissionUuid?: string;
  }) => Promise<SyncQueueRecord>;
  runSynchronization: (onlyUuid?: string) => Promise<void>;
  replaySyncedItemForIdempotencyTest: (item: SyncQueueRecord) => Promise<void>;

  // Notifications
  toasts: ToastMessage[];
  notify: (text: string, type?: 'success' | 'error' | 'info') => void;
}

const FieldCollectContext = createContext<FieldCollectContextValue | null>(null);

export const FieldCollectProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const browserOnline = useOnlineStatus();
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const isOnline = browserOnline && !simulatedOffline;

  const [authUser, setAuthUser] = useState<AuthUserDTO | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);

  const [surveys, setSurveys] = useState<SurveyDTO[]>([]);
  const [households, setHouseholds] = useState<HouseholdDTO[]>([]);
  const [assignments, setAssignments] = useState<AssignmentDTO[]>([]);
  const [responses, setResponses] = useState<SurveyResponseDTO[]>([]);
  const [qualityFlags, setQualityFlags] = useState<QualityFlagDTO[]>([]);
  const [team, setTeam] = useState<TeamMemberDTO[]>([]);
  const [activities, setActivities] = useState<ActivityDTO[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLogDTO[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsOverviewDTO | null>(null);
  const [loadingData, setLoadingData] = useState(false);

  const [cachedSurveys, setCachedSurveys] = useState<CachedSurveyRecord[]>([]);
  const [cachedHouseholds, setCachedHouseholds] = useState<HouseholdDTO[]>([]);
  const [drafts, setDrafts] = useState<EncryptedDraftRecord[]>([]);
  const [syncQueue, setSyncQueue] = useState<SyncQueueRecord[]>([]);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const syncLockRef = useRef(false);

  const notify = useCallback((text: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshOfflineStores = useCallback(async () => {
    try {
      const [cs, ch, dr, sq, lsa] = await Promise.all([
        getCachedSurveys(),
        getCachedHouseholds(),
        getEncryptedDrafts(),
        getSyncQueue(),
        getLocalMeta('last_sync_at'),
      ]);
      setCachedSurveys(cs);
      setCachedHouseholds(ch);
      setDrafts(dr);
      setSyncQueue(sq);
      setLastSyncAt(lsa);
    } catch (err) {
      console.error('IndexedDB refresh error:', err);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    if (!authUser) return;
    await refreshOfflineStores();
    if (!isOnline) return;

    setLoadingData(true);
    try {
      const promises: Array<Promise<unknown>> = [
        apiRequest<SurveyDTO[]>('/api/surveys').then(setSurveys),
        apiRequest<HouseholdDTO[]>('/api/households').then(setHouseholds),
        apiRequest<AssignmentDTO[]>('/api/assignments').then(setAssignments),
        apiRequest<SurveyResponseDTO[]>('/api/responses').then(setResponses),
        apiRequest<ActivityDTO[]>('/api/activity').then(setActivities),
        apiRequest<SyncLogDTO[]>('/api/sync/logs').then(setSyncLogs),
        apiRequest<AnalyticsOverviewDTO>('/api/analytics/overview').then(setAnalytics),
      ];

      if (authUser.role === 'admin' || authUser.role === 'researcher') {
        promises.push(
          apiRequest<QualityFlagDTO[]>('/api/quality/flags').then(setQualityFlags),
          apiRequest<TeamMemberDTO[]>('/api/users').then(setTeam)
        );
      }

      await Promise.allSettled(promises);
    } finally {
      setLoadingData(false);
    }
  }, [authUser, isOnline, refreshOfflineStores]);

  // Listen for Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setInMemoryToken(null);
        setAuthUser(null);
        setLoadingAuth(false);
        return;
      }

      try {
        const token = await fbUser.getIdToken();
        setInMemoryToken(token);
        const profile = await apiRequest<AuthUserDTO>('/api/auth/me');
        setAuthUser(profile);
        // Cache minimal non-sensitive profile metadata so reload works while offline
        await setLocalMeta('cached_profile', JSON.stringify(profile));
        setAuthError(null);
      } catch (err) {
        // Offline reload fallback using cached profile if browser is offline
        const cachedStr = await getLocalMeta('cached_profile').catch(() => null);
        if (!navigator.onLine && cachedStr) {
          setAuthUser(JSON.parse(cachedStr) as AuthUserDTO);
        } else {
          console.error('Auth sync error:', err);
          setAuthError('Unable to verify session with server. Please sign in again.');
          setAuthUser(null);
        }
      } finally {
        setLoadingAuth(false);
      }
    });

    return () => unsub();
  }, []);

  useEffect(() => {
    if (authUser) {
      refreshAll();
    }
  }, [authUser, refreshAll]);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const token = await cred.user.getIdToken();
      setInMemoryToken(token);
      const profile = await apiRequest<AuthUserDTO>('/api/auth/me');
      setAuthUser(profile);
      await setLocalMeta('cached_profile', JSON.stringify(profile));
      notify(`Signed in as ${profile.fullName} (${profile.role})`, 'success');
    } catch (err) {
      console.error('Google Sign-In failed:', err);
      setAuthError('Google Sign-In was cancelled or blocked. Please allow popups and try again.');
    }
  };

  const signOut = async () => {
    await firebaseSignOut(auth);
    setInMemoryToken(null);
    setVaultKey(null);
    setAuthUser(null);
  };

  const switchDemoRole = async (role: UserRole) => {
    if (!isOnline) {
      notify('Connect online to switch active RBAC role context.', 'error');
      return;
    }
    try {
      const updated = await apiRequest<AuthUserDTO>('/api/auth/role', {
        method: 'POST',
        body: { role },
      });
      setAuthUser(updated);
      await setLocalMeta('cached_profile', JSON.stringify(updated));
      notify(`Switched active RBAC role to ${role.toUpperCase()}`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Role switch failed', 'error');
    }
  };

  const unlockVault = async (passphrase: string) => {
    if (passphrase.trim().length < 4) {
      throw new Error('Passphrase must be at least 4 characters.');
    }
    let salt = await getLocalMeta('vault_kdf_salt');
    if (!salt) {
      salt = generateSaltBase64();
      await setLocalMeta('vault_kdf_salt', salt);
    }
    const derived = await deriveVaultKey(passphrase.trim(), salt);
    setVaultKey(derived);
    notify('Offline AES-256-GCM encryption vault unlocked in memory.', 'success');
  };

  const lockVault = () => {
    setVaultKey(null);
    notify('Offline encryption vault locked. Key cleared from memory.', 'info');
  };

  const downloadForOffline = async (surveyList?: SurveyDTO[]) => {
    const targetSurveys = surveyList ?? surveys;
    if (targetSurveys.length === 0) {
      notify('No surveys available to download.', 'info');
      return;
    }
    for (const s of targetSurveys) {
      await cacheSurveyOffline(s);
    }
    if (households.length > 0) {
      await cacheHouseholdsOffline(households);
    }
    await setLocalMeta('last_offline_download', new Date().toISOString());
    await refreshOfflineStores();
    notify(
      `Cached ${targetSurveys.length} survey form(s) and ${households.length} household(s) in IndexedDB.`,
      'success'
    );
  };

  const saveDraftEncrypted = async (
    draftKey: string,
    surveyId: number,
    surveyTitle: string,
    householdLabel: string,
    data: unknown
  ) => {
    if (!vaultKey) return;
    const encrypted = await encryptJsonPayload(vaultKey, data);
    await saveEncryptedDraft({
      draftKey,
      surveyId,
      surveyTitle,
      householdLabel,
      updatedAt: new Date().toISOString(),
      encrypted,
    });
    await refreshOfflineStores();
  };

  const loadDraftDecrypted = async <T,>(draft: EncryptedDraftRecord): Promise<T> => {
    if (!vaultKey) {
      throw new Error('Unlock your offline encryption vault first to decrypt drafts.');
    }
    return decryptJsonPayload<T>(vaultKey, draft.encrypted);
  };

  const removeDraft = async (draftKey: string) => {
    await deleteEncryptedDraft(draftKey);
    await refreshOfflineStores();
  };

  const runSynchronization = useCallback(
    async (onlyUuid?: string) => {
      if (!isOnline) {
        notify('Currently offline. Queued submissions will sync automatically once online.', 'info');
        return;
      }
      if (!vaultKey) {
        notify('Unlock the Field Encryption Vault to decrypt and synchronize pending queue items.', 'error');
        return;
      }
      if (syncLockRef.current) return;

      const queue = await getSyncQueue();
      const pendingItems = queue.filter((q) => {
        if (onlyUuid) return q.submissionUuid === onlyUuid;
        return q.status === 'pending' || q.status === 'failed';
      });

      if (pendingItems.length === 0) {
        if (!onlyUuid) notify('All local records are already synchronized.', 'info');
        return;
      }

      syncLockRef.current = true;
      setIsSyncing(true);

      try {
        const batchPayload: Array<{
          submissionUuid: string;
          operationType: string;
          clientTimestamp: string;
          payload: unknown;
        }> = [];

        for (const item of pendingItems) {
          try {
            const decrypted = await decryptJsonPayload<Record<string, unknown>>(vaultKey, item.encrypted);
            await updateSyncQueueRecord({ ...item, status: 'syncing', updatedAt: new Date().toISOString() });
            batchPayload.push({
              submissionUuid: item.submissionUuid,
              operationType: item.operationType,
              clientTimestamp: item.clientTimestamp,
              payload: decrypted,
            });
          } catch {
            await updateSyncQueueRecord({
              ...item,
              status: 'failed',
              lastError: 'Decryption failed — verify you unlocked the vault with the same passphrase used when saving.',
              updatedAt: new Date().toISOString(),
            });
          }
        }

        if (batchPayload.length === 0) {
          await refreshOfflineStores();
          notify('Could not decrypt pending records with current vault passphrase.', 'error');
          return;
        }

        const resp = await apiRequest<{
          serverTimestamp: string;
          processed: number;
          results: Array<{
            submissionUuid: string;
            status: 'success' | 'duplicate_ignored' | 'conflict' | 'failed';
            message: string;
          }>;
        }>('/api/sync/batch', {
          method: 'POST',
          body: { items: batchPayload },
        });

        let syncedCount = 0;
        let conflictCount = 0;
        let dupCount = 0;

        for (const resItem of resp.results) {
          const orig = pendingItems.find((p) => p.submissionUuid === resItem.submissionUuid);
          if (!orig) continue;

          if (resItem.status === 'success' || resItem.status === 'duplicate_ignored') {
            if (resItem.status === 'duplicate_ignored') dupCount++;
            else syncedCount++;
            await updateSyncQueueRecord({
              ...orig,
              status: 'synced',
              lastError: resItem.status === 'duplicate_ignored' ? resItem.message : null,
              updatedAt: resp.serverTimestamp,
            });
          } else if (resItem.status === 'conflict') {
            conflictCount++;
            await updateSyncQueueRecord({
              ...orig,
              status: 'conflict',
              lastError: resItem.message,
              updatedAt: resp.serverTimestamp,
            });
          } else {
            await updateSyncQueueRecord({
              ...orig,
              status: 'failed',
              retryCount: orig.retryCount + 1,
              lastError: resItem.message,
              updatedAt: resp.serverTimestamp,
            });
          }
        }

        await setLocalMeta('last_sync_at', resp.serverTimestamp);
        await refreshOfflineStores();
        await refreshAll();

        if (conflictCount > 0) {
          notify(
            `Sync finished: ${syncedCount} synced, ${conflictCount} conflict(s) flagged for review.`,
            'info'
          );
        } else if (dupCount > 0) {
          notify(
            `Idempotency verified: ${dupCount} duplicate replay(s) safely prevented, ${syncedCount} new synced.`,
            'success'
          );
        } else {
          notify(`Successfully synchronized ${syncedCount} encrypted record(s) to Cloud SQL.`, 'success');
        }
      } catch (err) {
        console.error('Synchronization error:', err);
        for (const item of pendingItems) {
          await updateSyncQueueRecord({
            ...item,
            status: 'failed',
            retryCount: item.retryCount + 1,
            lastError: err instanceof Error ? err.message : 'Network failure during sync',
            updatedAt: new Date().toISOString(),
          });
        }
        await refreshOfflineStores();
        notify('Synchronization interrupted. Records remain safely queued for retry.', 'error');
      } finally {
        syncLockRef.current = false;
        setIsSyncing(false);
      }
    },
    [isOnline, vaultKey, notify, refreshOfflineStores, refreshAll]
  );

  const queueSubmission = async (params: {
    operationType: 'response_sync' | 'household_sync';
    summaryLabel: string;
    surveyVersionNumber?: number;
    payload: unknown;
    submissionUuid?: string;
  }) => {
    if (!vaultKey) {
      throw new Error('Unlock your Field Encryption Vault before saving encrypted offline records.');
    }
    const submissionUuid = params.submissionUuid || crypto.randomUUID();
    const payloadHash = await computePayloadHash(params.payload);
    const enrichedPayload =
      typeof params.payload === 'object' && params.payload !== null
        ? { ...(params.payload as Record<string, unknown>), payloadHash }
        : params.payload;
    const encrypted = await encryptJsonPayload(vaultKey, enrichedPayload);

    const record: SyncQueueRecord = {
      submissionUuid,
      operationType: params.operationType,
      summaryLabel: params.summaryLabel,
      surveyVersionNumber: params.surveyVersionNumber,
      status: 'pending',
      retryCount: 0,
      lastError: null,
      clientTimestamp: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      payloadHash,
      encrypted,
    };

    await enqueueSyncRecord(record);
    await refreshOfflineStores();

    // Register Background Sync where browser supports it
    if ('serviceWorker' in navigator && 'SyncManager' in window) {
      navigator.serviceWorker.ready
        .then((reg) => {
          const syncMgr = (reg as unknown as { sync?: { register: (tag: string) => Promise<void> } }).sync;
          return syncMgr?.register('fieldcollect-sync');
        })
        .catch(() => {});
    }

    return record;
  };

  const replaySyncedItemForIdempotencyTest = async (item: SyncQueueRecord) => {
    if (!isOnline || !vaultKey) {
      notify('Must be online with vault unlocked to test idempotent replay.', 'error');
      return;
    }
    await updateSyncQueueRecord({ ...item, status: 'pending', updatedAt: new Date().toISOString() });
    await refreshOfflineStores();
    await runSynchronization(item.submissionUuid);
  };

  // Automatic synchronization trigger whenever connectivity returns!
  useEffect(() => {
    if (isOnline && authUser && vaultKey) {
      const hasPending = syncQueue.some((q) => q.status === 'pending' || q.status === 'failed');
      if (hasPending && !syncLockRef.current) {
        const timer = setTimeout(() => {
          runSynchronization();
        }, 700);
        return () => clearTimeout(timer);
      }
    }
  }, [isOnline, authUser, vaultKey, syncQueue, runSynchronization]);

  return (
    <FieldCollectContext.Provider
      value={{
        authUser,
        loadingAuth,
        authError,
        signInWithGoogle,
        signOut,
        switchDemoRole,
        browserOnline,
        simulatedOffline,
        isOnline,
        toggleSimulatedOffline: () => {
          setSimulatedOffline((prev) => {
            const next = !prev;
            notify(
              next
                ? 'Field Offline Mode simulated — new data will encrypt into IndexedDB queue.'
                : 'Connectivity restored — checking pending sync queue.',
              'info'
            );
            return next;
          });
        },
        isVaultUnlocked: !!vaultKey,
        vaultKey,
        unlockVault,
        lockVault,
        surveys,
        households,
        assignments,
        responses,
        qualityFlags,
        team,
        activities,
        syncLogs,
        analytics,
        loadingData,
        refreshAll,
        cachedSurveys,
        cachedHouseholds,
        drafts,
        syncQueue,
        lastSyncAt,
        isSyncing,
        downloadForOffline,
        saveDraftEncrypted,
        loadDraftDecrypted,
        removeDraft,
        queueSubmission,
        runSynchronization,
        replaySyncedItemForIdempotencyTest,
        toasts,
        notify,
      }}
    >
      {children}
    </FieldCollectContext.Provider>
  );
};

export function useFieldCollect() {
  const ctx = useContext(FieldCollectContext);
  if (!ctx) throw new Error('useFieldCollect must be used within FieldCollectProvider');
  return ctx;
}
