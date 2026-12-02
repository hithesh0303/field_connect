import React from 'react';
import {
  ArrowRight,
  ClipboardList,
  Download,
  RefreshCw,
  ShieldAlert,
  Users,
  Home,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { useFieldCollect } from '../context/FieldCollectContext';

interface DashboardViewProps {
  onNavigate: (page: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ onNavigate }) => {
  const {
    authUser,
    analytics,
    assignments,
    activities,
    syncQueue,
    cachedSurveys,
    isOnline,
    isVaultUnlocked,
    downloadForOffline,
    runSynchronization,
    isSyncing,
  } = useFieldCollect();

  const role = authUser?.role ?? 'enumerator';
  const pendingLocalCount = syncQueue.filter((q) => q.status === 'pending' || q.status === 'failed').length;
  const kpis = analytics?.kpis;

  const roleHeadline =
    role === 'admin'
      ? 'Operations Command Center'
      : role === 'researcher'
      ? 'Research & Data Integrity Overview'
      : 'Field Enumerator Workspace';

  const roleSubtitle =
    role === 'admin'
      ? 'Monitor household registrations, survey versions, enumerator progress, and conflict-safe synchronization across field clusters.'
      : role === 'researcher'
      ? 'Design survey instruments, audit data quality flags, inspect geographic distribution, and export research datasets.'
      : 'Download assigned surveys before entering offline zones, collect encrypted household interviews, and sync on return.';

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-slate-200 pb-6">
        <div>
          <p className="text-xs font-medium text-teal-700">
            {role === 'admin'
              ? 'Administrator Dashboard'
              : role === 'researcher'
              ? 'Researcher Dashboard'
              : 'Enumerator Dashboard'}
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            {roleHeadline}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">{roleSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {role === 'enumerator' ? (
            <>
              <button
                type="button"
                onClick={() => downloadForOffline()}
                disabled={!isOnline}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Download Forms Offline
              </button>
              <button
                type="button"
                onClick={() => onNavigate('offline-capture')}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap cursor-pointer"
              >
                Start Offline Survey
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onNavigate('survey-builder')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <ClipboardList className="h-3.5 w-3.5" />
                Open Form Builder
              </button>
              <button
                type="button"
                onClick={() => onNavigate('analytics')}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap cursor-pointer"
              >
                Analytics &amp; GPS Map
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Primary KPI Grid — Single Elevation Hairline Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Registered Households</span>
            <Home className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-3 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {kpis?.totalHouseholds ?? 0}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Verified across active field clusters
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Completed Surveys</span>
            <CheckCircle2 className="h-4 w-4 text-teal-600" />
          </div>
          <div className="mt-3 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {kpis?.completedSurveys ?? 0}
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            Avg quality score: <span className="font-semibold text-slate-700">{kpis?.avgQualityScore ?? 100}%</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Local Sync Queue</span>
            <RefreshCw className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-3 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {pendingLocalCount}
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            {cachedSurveys.length} form(s) cached · Vault {isVaultUnlocked ? 'Unlocked' : 'Locked'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{role === 'enumerator' ? 'Active Assignments' : 'Quality Flags & Conflicts'}</span>
            {role === 'enumerator' ? (
              <Users className="h-4 w-4 text-slate-400" />
            ) : (
              <ShieldAlert className="h-4 w-4 text-red-600" />
            )}
          </div>
          <div className="mt-3 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {role === 'enumerator'
              ? assignments.length
              : (kpis?.openQualityFlags ?? 0) + (kpis?.activeConflicts ?? 0)}
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            {role === 'enumerator'
              ? `${kpis?.pendingAssignments ?? 0} active field wave(s)`
              : `${kpis?.openQualityFlags ?? 0} quality flags · ${kpis?.activeConflicts ?? 0} sync conflicts`}
          </div>
        </div>
      </div>

      {/* Pending Offline Sync Callout (only when items exist) */}
      {pendingLocalCount > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/70 px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-amber-700 mt-0.5 shrink-0" />
            <div>
              <div className="text-sm font-semibold text-slate-900">
                {pendingLocalCount} encrypted offline submission(s) waiting in IndexedDB
              </div>
              <p className="text-xs text-slate-700 mt-0.5">
                {isOnline
                  ? isVaultUnlocked
                    ? 'Connectivity is available. Synchronize now to replicate records to Cloud SQL.'
                    : 'Unlock your Field Encryption Vault in Offline Capture or Sync Manager to decrypt and upload.'
                  : 'Offline mode active. Records will synchronize automatically when connectivity returns.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => (isVaultUnlocked ? runSynchronization() : onNavigate('sync-manager'))}
            disabled={isSyncing}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isSyncing ? 'Syncing...' : isVaultUnlocked ? 'Sync Queue Now' : 'Open Sync Manager'}
          </button>
        </div>
      )}

      {/* Two-Column Operational Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Survey Assignments Progress */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Active Survey Assignments
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Field collection targets and completion ratios by cluster
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(role === 'enumerator' ? 'offline-capture' : 'assignments')}
              className="text-xs font-semibold text-teal-700 hover:text-teal-900 transition-colors whitespace-nowrap cursor-pointer"
            >
              View all
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="px-5 py-3">Survey</th>
                  <th className="px-4 py-3">Enumerator</th>
                  <th className="px-4 py-3">Region</th>
                  <th className="px-4 py-3 text-right">Progress</th>
                  <th className="px-5 py-3 text-right">Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {assignments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-sm text-slate-500">
                      No survey assignments scheduled yet.
                    </td>
                  </tr>
                ) : (
                  assignments.slice(0, 6).map((a) => {
                    const pct = Math.min(100, Math.round((a.completedCount / Math.max(1, a.targetCount)) * 100));
                    return (
                      <tr key={a.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <div className="font-medium text-slate-900">{a.surveyTitle}</div>
                          <div className="font-mono text-xs text-slate-500">{a.surveyCode}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{a.enumeratorName}</td>
                        <td className="px-4 py-3 text-slate-600">{a.targetRegion}</td>
                        <td className="px-4 py-3 text-right">
                          <div className="font-mono text-xs font-medium text-slate-800 tabular-nums">
                            {a.completedCount} / {a.targetCount} ({pct}%)
                          </div>
                          <div className="mt-1 h-1.5 w-24 ml-auto rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full bg-teal-600 rounded-full"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                          {a.dueDate}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Recent Field Activity Feed */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Recent Field Activity
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Timestamped registrations, downloads, and sync events
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('sync-manager')}
              className="text-xs font-semibold text-teal-700 hover:text-teal-900 transition-colors cursor-pointer"
            >
              Sync logs
            </button>
          </div>

          <div className="divide-y divide-slate-100 flex-1">
            {activities.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No field activity logged yet.
              </div>
            ) : (
              activities.slice(0, 6).map((act) => (
                <div key={act.id} className="px-5 py-3.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-slate-800">{act.userName}</span>
                    <span className="font-mono tabular-nums">
                      {new Date(act.createdAt).toLocaleString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-700 leading-relaxed">{act.description}</p>
                  {act.gpsLatitude != null && act.gpsLongitude != null && (
                    <div className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
                      GPS {act.gpsLatitude.toFixed(4)}, {act.gpsLongitude.toFixed(4)}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
