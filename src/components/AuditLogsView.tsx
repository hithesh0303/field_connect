import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { useFieldCollect } from '../context/FieldCollectContext';
import { apiRequest } from '../lib/api';
import type { AuditLogDTO } from '../types/fieldcollect';

export const AuditLogsView: React.FC = () => {
  const { isOnline, notify } = useFieldCollect();
  const [logs, setLogs] = useState<AuditLogDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState('all');

  const loadLogs = useCallback(async () => {
    if (!isOnline) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await apiRequest<AuditLogDTO[]>('/api/audit-logs');
      setLogs(data);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load audit trail', 'error');
    } finally {
      setLoading(false);
    }
  }, [isOnline, notify]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const entityTypes = useMemo(
    () => Array.from(new Set(logs.map((l) => l.entityType))).sort(),
    [logs]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (entityFilter !== 'all' && l.entityType !== entityFilter) return false;
      if (!q) return true;
      return (
        l.action.toLowerCase().includes(q) ||
        l.userName.toLowerCase().includes(q) ||
        l.entityType.toLowerCase().includes(q) ||
        l.entityId.toLowerCase().includes(q) ||
        l.detailsJson.toLowerCase().includes(q)
      );
    });
  }, [logs, search, entityFilter]);

  const formatDetails = (raw: string) => {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const entries = Object.entries(parsed).filter(([, v]) => v !== undefined && v !== null && v !== '');
      if (entries.length === 0) return '—';
      return entries
        .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
        .join(' · ');
    } catch {
      return raw || '—';
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-teal-700">Module 4 · Security &amp; Governance</p>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">
            System Audit Trail
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Immutable administrative log of schema publishes, user role updates, conflict resolutions, quality reviews, and household changes.
          </p>
        </div>

        <button
          type="button"
          onClick={loadLogs}
          disabled={loading || !isOnline}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors shrink-0 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Log
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by action, user, entity ID, or details..."
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
          />
        </div>
        <select
          value={entityFilter}
          onChange={(e) => setEntityFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
        >
          <option value="all">All Entities ({logs.length})</option>
          {entityTypes.map((et) => (
            <option key={et} value={et}>
              {et.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
      </div>

      {/* Audit Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
          <span className="font-display text-sm font-semibold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-teal-700" />
            Recorded Governance Events ({filtered.length})
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="px-5 py-3">Timestamp</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Target</th>
                <th className="px-5 py-3">Event Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-sm text-slate-500">
                    Loading audit logs...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-sm text-slate-500">
                    No audit events match your filter criteria.
                  </td>
                </tr>
              ) : (
                filtered.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3 font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
                      {new Date(entry.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold text-slate-900 whitespace-nowrap">
                      {entry.userName}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-teal-800 whitespace-nowrap">
                      {entry.action}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {entry.entityType} #{entry.entityId}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600 max-w-md break-words">
                      {formatDetails(entry.detailsJson)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
