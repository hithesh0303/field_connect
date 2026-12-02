import type { HouseholdDTO, SurveyDTO } from '../types/fieldcollect';
import type { EncryptedEnvelope } from './crypto';

const DB_NAME = 'fieldcollect_offline_v1';
const DB_VERSION = 1;

export interface CachedSurveyRecord {
  id: number;
  code: string;
  title: string;
  currentVersion: number;
  downloadedAt: string;
  survey: SurveyDTO;
}

export interface EncryptedDraftRecord {
  draftKey: string; // e.g. `survey-${surveyId}-hh-${householdId}`
  surveyId: number;
  surveyTitle: string;
  householdLabel: string;
  updatedAt: string;
  encrypted: EncryptedEnvelope;
}

export interface SyncQueueRecord {
  submissionUuid: string; // Primary key & idempotency key
  operationType: 'response_sync' | 'household_sync';
  summaryLabel: string;
  surveyVersionNumber?: number;
  status: 'pending' | 'syncing' | 'synced' | 'conflict' | 'failed';
  retryCount: number;
  lastError: string | null;
  clientTimestamp: string;
  updatedAt: string;
  payloadHash: string;
  encrypted: EncryptedEnvelope;
}

export interface LocalMetaRecord {
  key: string;
  value: string;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('cached_surveys')) {
        db.createObjectStore('cached_surveys', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('cached_households')) {
        db.createObjectStore('cached_households', { keyPath: 'clientUuid' });
      }
      if (!db.objectStoreNames.contains('encrypted_drafts')) {
        db.createObjectStore('encrypted_drafts', { keyPath: 'draftKey' });
      }
      if (!db.objectStoreNames.contains('sync_queue')) {
        const store = db.createObjectStore('sync_queue', { keyPath: 'submissionUuid' });
        store.createIndex('status', 'status', { unique: false });
      }
      if (!db.objectStoreNames.contains('local_meta')) {
        db.createObjectStore('local_meta', { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Meta helpers
export async function getLocalMeta(key: string): Promise<string | null> {
  const rec = await withStore<LocalMetaRecord | undefined>('local_meta', 'readonly', (s) => s.get(key));
  return rec?.value ?? null;
}

export async function setLocalMeta(key: string, value: string): Promise<void> {
  await withStore('local_meta', 'readwrite', (s) => s.put({ key, value }));
}

// Cached surveys for offline capture
export async function cacheSurveyOffline(survey: SurveyDTO): Promise<CachedSurveyRecord> {
  const rec: CachedSurveyRecord = {
    id: survey.id,
    code: survey.code,
    title: survey.title,
    currentVersion: survey.currentVersion,
    downloadedAt: new Date().toISOString(),
    survey,
  };
  await withStore('cached_surveys', 'readwrite', (s) => s.put(rec));
  return rec;
}

export async function getCachedSurveys(): Promise<CachedSurveyRecord[]> {
  return withStore<CachedSurveyRecord[]>('cached_surveys', 'readonly', (s) => s.getAll());
}

// Cached households
export async function cacheHouseholdsOffline(list: HouseholdDTO[]): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('cached_households', 'readwrite');
    const store = tx.objectStore('cached_households');
    for (const h of list) {
      store.put(h);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getCachedHouseholds(): Promise<HouseholdDTO[]> {
  return withStore<HouseholdDTO[]>('cached_households', 'readonly', (s) => s.getAll());
}

// Encrypted Auto-Saved Drafts
export async function saveEncryptedDraft(draft: EncryptedDraftRecord): Promise<void> {
  await withStore('encrypted_drafts', 'readwrite', (s) => s.put(draft));
}

export async function getEncryptedDrafts(): Promise<EncryptedDraftRecord[]> {
  return withStore<EncryptedDraftRecord[]>('encrypted_drafts', 'readonly', (s) => s.getAll());
}

export async function deleteEncryptedDraft(draftKey: string): Promise<void> {
  await withStore('encrypted_drafts', 'readwrite', (s) => s.delete(draftKey));
}

// Encrypted Sync Queue
export async function enqueueSyncRecord(record: SyncQueueRecord): Promise<void> {
  await withStore('sync_queue', 'readwrite', (s) => s.put(record));
}

export async function getSyncQueue(): Promise<SyncQueueRecord[]> {
  const all = await withStore<SyncQueueRecord[]>('sync_queue', 'readonly', (s) => s.getAll());
  return all.sort((a, b) => b.clientTimestamp.localeCompare(a.clientTimestamp));
}

export async function updateSyncQueueRecord(record: SyncQueueRecord): Promise<void> {
  await withStore('sync_queue', 'readwrite', (s) => s.put(record));
}

export async function removeSyncQueueRecord(submissionUuid: string): Promise<void> {
  await withStore('sync_queue', 'readwrite', (s) => s.delete(submissionUuid));
}
