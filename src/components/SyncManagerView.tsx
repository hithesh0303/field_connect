import React, { useMemo, useState } from 'react';
import {
  RefreshCw,
  Wifi,
  WifiOff,
  Lock,
  AlertTriangle,
  CheckCircle2,
  Repeat,
  Eye,
  X,
} from 'lucide-react';
import { useFieldCollect } from '../context/FieldCollectContext';
import { apiRequest } from '../lib/api';
import type { SyncQueueRecord } from '../lib/offlineDb';

export const SyncManagerView: React.FC = () => {
  const {
    authUser,
    isOnline,
    simulatedOffline,
    toggleSimulatedOffline,
    isVaultUnlocked,
    unlockVault,
    syncQueue,
    syncLogs,
    responses,
    lastSyncAt,
    isSyncing,
    runSynchronization,
    replaySyncedItemForIdempotencyTest,
    refreshAll,
    notify,
  } = useFieldCollect();

  const [inspectCipher, setInspectCipher] = useState<SyncQueueRecord | null>(null);
  const [passphrase, setPassphrase] = useState('fieldcollect-2026');
  const [resolvingId, setResolvingId] = useState<number | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');

  const pendingCount = syncQueue.filter((q) => q.status === 'pending' || q.status === 'failed').length;
  const conflicts = useMemo(
    () => responses.filter((r) => r.status === 'conflict'),
    [responses]
  );
  const canResolveConflicts = authUser?.role === 'admin' || authUser?.role === 'researcher';

  const handleResolveConflict = async (
    responseId: number,
    resolution: 'accept_incoming' | 'discard_conflict'
  ) => {
    if (!isOnline) {
      notify('Connect online to resolve central server conflicts.', 'error');
      return;
    }
    setResolvingId(responseId);
    try {
      await apiRequest(`/api/sync/conflicts/${responseId}/resolve`, {
        method: 'POST',
        body: {
          resolution,
          notes:
            resolutionNote.trim() ||
            (resolution === 'accept_incoming'
              ? 'Supervisor verified offline payload despite schema drift'
              : 'Flagged for field recollection'),
        },
      });
      setResolutionNote('');
      await refreshAll();
      notify('Conflict resolved and logged to audit trail.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Conflict resolution failed', 'error');
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-teal-700">
            Module 3 · Conflict-Safe Synchronization &amp; Replication
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">
            Synchronization Queue, Conflict Resolution &amp; Logs
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Every offline record carries a unique idempotency UUID, SHA-256 payload hash, and schema version stamp. Conflicts are never silently overwritten.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={toggleSimulatedOffline}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            {isOnline ? <Wifi className="h-3.5 w-3.5 text-emerald-700" /> : <WifiOff className="h-3.5 w-3.5 text-amber-700" />}
            {simulatedOffline ? 'Restore Online Mode' : 'Simulate Offline'}
          </button>
          <button
            type="button"
            onClick={() => runSynchronization()}
            disabled={isSyncing || !isOnline}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            {isSyncing ? 'Synchronizing...' : `Sync Queue Now (${pendingCount})`}
          </button>
        </div>
      </div>

      {/* Sync Telemetry Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Network Connectivity</div>
          <div className="mt-1.5 text-base font-bold text-slate-900 flex items-center gap-2">
            {isOnline ? (
              <>
                <Wifi className="h-4 w-4 text-emerald-700" /> Online &amp; Auto-Sync Ready
              </>
            ) : (
              <>
                <WifiOff className="h-4 w-4 text-amber-700" /> Offline (Local Queue Active)
              </>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Pending / Retry Queue</div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {pendingCount}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Active Server Conflicts</div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-red-700 tabular-nums">
            {conflicts.length}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Last Synchronization</div>
          <div className="mt-1.5 font-mono text-xs font-medium text-slate-800 tabular-nums">
            {lastSyncAt ? new Date(lastSyncAt).toLocaleString() : 'Not yet synced in this session'}
          </div>
        </div>
      </div>

      {/* Quick Vault Unlock if locked while items pending */}
      {!isVaultUnlocked && pendingCount > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-xs text-amber-950">
            <Lock className="h-4 w-4 text-amber-700 shrink-0" />
            <span>Unlock the AES-256-GCM vault to decrypt pending IndexedDB records for upload.</span>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await unlockVault(passphrase);
            }}
            className="flex items-center gap-2"
          >
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-mono text-xs w-44"
            />
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              Unlock &amp; Sync
            </button>
          </form>
        </div>
      )}

      {/* Conflict Resolution Workbench */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              Conflict Detection &amp; Resolution Queue ({conflicts.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Immutable submissions flagged for schema version drift or concurrent household submissions.
            </p>
          </div>
        </div>

        {conflicts.length === 0 ? (
          <div className="p-6 text-sm text-slate-500 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Zero unresolved synchronization conflicts.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {conflicts.map((c) => (
              <div key={c.id} className="p-5 space-y-4">
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-slate-900">
                      {c.surveyTitle} — {c.householdCode} ({c.householdHead})
                    </div>
                    <div className="font-mono text-xs text-slate-500">
                      UUID {c.submissionUuid} · Submitted v{c.surveyVersionNumber} · By {c.enumeratorName}
                    </div>
                    <p className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mt-2">
                      <strong>Conflict Cause:</strong> {c.conflictReason}
                    </p>
                  </div>

                  {canResolveConflicts ? (
                    <div className="flex flex-col gap-2 min-w-[260px]">
                      <input
                        type="text"
                        value={resolutionNote}
                        onChange={(e) => setResolutionNote(e.target.value)}
                        placeholder="Supervisor resolution notes..."
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={resolvingId === c.id}
                          onClick={() => handleResolveConflict(c.id, 'accept_incoming')}
                          className="flex-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                        >
                          Accept &amp; Verify
                        </button>
                        <button
                          type="button"
                          disabled={resolvingId === c.id}
                          onClick={() => handleResolveConflict(c.id, 'discard_conflict')}
                          className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          Flag for Recollection
                        </button>
                      </div>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-500">Awaiting Admin/Researcher resolution</span>
                  )}
                </div>

                {/* Captured Answers Preview */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                  {c.answers.map((a, idx) => (
                    <div key={idx} className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs">
                      <div className="text-slate-500 truncate">{a.questionLabel}</div>
                      <div className="font-semibold text-slate-900 mt-0.5">{a.answerValue || '—'}</div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Local IndexedDB Encrypted Sync Queue */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Local Device Encrypted Sync Queue (IndexedDB)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Inspect raw AES-256-GCM ciphertext stored locally or test idempotent replay protection.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="px-5 py-3">Idempotency UUID</th>
                <th className="px-4 py-3">Record</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Retries</th>
                <th className="px-4 py-3">Queued At</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {syncQueue.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-sm text-slate-500">
                    No local offline submissions recorded on this browser yet. Submit a survey in Offline Capture to see encrypted records here.
                  </td>
                </tr>
              ) : (
                syncQueue.map((item) => (
                  <tr key={item.submissionUuid} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3 font-mono text-xs text-slate-700">
                      {item.submissionUuid.slice(0, 14)}…
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 text-xs">{item.summaryLabel}</div>
                      {item.lastError && (
                        <div className="text-[11px] text-amber-800 mt-0.5">{item.lastError}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold">
                      <span
                        className={
                          item.status === 'synced'
                            ? 'text-emerald-700'
                            : item.status === 'conflict' || item.status === 'failed'
                            ? 'text-red-700'
                            : 'text-amber-700'
                        }
                      >
                        {item.status.toUpperCase()}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      {item.retryCount}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums">
                      {new Date(item.clientTimestamp).toLocaleTimeString()}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setInspectCipher(item)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Ciphertext
                        </button>
                        {item.status === 'synced' ? (
                          <button
                            type="button"
                            onClick={() => replaySyncedItemForIdempotencyTest(item)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 cursor-pointer"
                            title="Re-send the same UUID to verify duplicate submission prevention"
                          >
                            <Repeat className="h-3.5 w-3.5" />
                            Test Replay
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => runSynchronization(item.submissionUuid)}
                            disabled={!isOnline || isSyncing}
                            className="text-xs font-semibold text-teal-700 hover:underline disabled:opacity-40 cursor-pointer"
                          >
                            Retry
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Central Server Sync History Logs */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Central Server Synchronization History (sync_logs)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="px-5 py-3">Submission UUID</th>
                <th className="px-4 py-3">Operation</th>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Outcome</th>
                <th className="px-4 py-3">Notes</th>
                <th className="px-5 py-3 text-right">Server Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {syncLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/60">
                  <td className="px-5 py-3 font-mono text-xs text-slate-700">
                    {log.submissionUuid.slice(0, 16)}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">{log.operationType}</td>
                  <td className="px-4 py-3 text-xs text-slate-700">{log.userName}</td>
                  <td className="px-4 py-3 text-xs font-semibold">
                    <span
                      className={
                        log.status === 'success'
                          ? 'text-emerald-700'
                          : log.status === 'duplicate_ignored'
                          ? 'text-teal-700'
                          : 'text-red-700'
                      }
                    >
                      {log.status} ({log.httpStatus})
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 max-w-md truncate">
                    {log.errorMessage || 'Replicated cleanly'}
                  </td>
                  <td className="px-5 py-3 text-right font-mono text-xs text-slate-500 tabular-nums">
                    {new Date(log.serverTimestamp).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Encrypted Ciphertext Inspector Modal */}
      {inspectCipher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900">
                IndexedDB Encrypted Envelope Inspector
              </h3>
              <button
                type="button"
                onClick={() => setInspectCipher(null)}
                className="text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-xs font-mono">
              <div>
                <span className="text-slate-500">Algorithm:</span>{' '}
                <span className="text-slate-900 font-semibold">{inspectCipher.encrypted.algorithm}</span>
              </div>
              <div>
                <span className="text-slate-500">KDF:</span>{' '}
                <span className="text-slate-900">{inspectCipher.encrypted.kdf}</span>
              </div>
              <div>
                <span className="text-slate-500">SHA-256 Integrity Hash:</span>{' '}
                <span className="text-slate-900 break-all">{inspectCipher.payloadHash}</span>
              </div>
              <div>
                <span className="text-slate-500">96-bit Random IV (Base64):</span>{' '}
                <span className="text-slate-900">{inspectCipher.encrypted.ivBase64}</span>
              </div>
              <div>
                <div className="text-slate-500 mb-1">Encrypted Ciphertext Stored in IndexedDB:</div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 max-h-48 overflow-y-auto break-all text-[11px] text-slate-700">
                  {inspectCipher.encrypted.ciphertextBase64}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
