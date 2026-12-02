import React, { useMemo, useState } from 'react';
import { CheckCircle2, Eye, Flag, ShieldAlert, X } from 'lucide-react';
import { useFieldCollect } from '../context/FieldCollectContext';
import { apiRequest } from '../lib/api';
import type { SurveyResponseDTO } from '../types/fieldcollect';

export const DataQualityView: React.FC = () => {
  const { qualityFlags, responses, refreshAll, notify, isOnline } = useFieldCollect();
  const [filterStatus, setFilterStatus] = useState<'open' | 'resolved' | 'all'>('open');
  const [severityFilter, setSeverityFilter] = useState<'all' | 'high' | 'medium' | 'low'>('all');
  const [inspectResponse, setInspectResponse] = useState<SurveyResponseDTO | null>(null);
  const [resolvingId, setResolvingId] = useState<number | null>(null);

  // Manual Flag Submission Modal State
  const [showFlagModal, setShowFlagModal] = useState(false);
  const [flagResponseId, setFlagResponseId] = useState<string>('');
  const [flagType, setFlagType] = useState('manual_review');
  const [flagSeverity, setFlagSeverity] = useState<'low' | 'medium' | 'high'>('medium');
  const [flagDescription, setFlagDescription] = useState('');
  const [creatingFlag, setCreatingFlag] = useState(false);

  const filteredFlags = useMemo(() => {
    return qualityFlags.filter((f) => {
      if (filterStatus === 'open' && f.resolved) return false;
      if (filterStatus === 'resolved' && !f.resolved) return false;
      if (severityFilter !== 'all' && f.severity !== severityFilter) return false;
      return true;
    });
  }, [qualityFlags, filterStatus, severityFilter]);

  const handleResolve = async (flagId: number) => {
    if (!isOnline) {
      notify('Connect online to resolve data quality flags.', 'error');
      return;
    }
    setResolvingId(flagId);
    try {
      await apiRequest(`/api/quality/flags/${flagId}/resolve`, { method: 'PATCH' });
      await refreshAll();
      notify('Quality flag verified and marked resolved.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to resolve flag', 'error');
    } finally {
      setResolvingId(null);
    }
  };

  const handleCreateFlag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      notify('Connect online to flag submissions for administrative review.', 'error');
      return;
    }
    if (!flagResponseId || !flagDescription.trim()) {
      notify('Select a submission and enter a review reason.', 'error');
      return;
    }
    setCreatingFlag(true);
    try {
      await apiRequest('/api/quality/flags', {
        method: 'POST',
        body: {
          responseId: Number(flagResponseId),
          flagType,
          severity: flagSeverity,
          description: flagDescription.trim(),
        },
      });
      await refreshAll();
      setShowFlagModal(false);
      setFlagResponseId('');
      setFlagDescription('');
      notify('Submission flagged for administrative review.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to create quality flag', 'error');
    } finally {
      setCreatingFlag(false);
    }
  };

  const openCount = qualityFlags.filter((f) => !f.resolved).length;
  const highCount = qualityFlags.filter((f) => !f.resolved && f.severity === 'high').length;
  const avgScore =
    responses.length > 0
      ? Math.round(responses.reduce((s, r) => s + r.qualityScore, 0) / responses.length)
      : 100;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-teal-700">Module 4 · Automated Validation &amp; Auditing</p>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">Data Quality Monitoring</h1>
          <p className="mt-1 text-sm text-slate-600">
            Automated server-side inspection for missing mandatory fields, out-of-range answers, inconsistent logic, duplicate households, and rushed interviews.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (!flagResponseId && responses[0]) setFlagResponseId(String(responses[0].id));
            setShowFlagModal(true);
          }}
          disabled={responses.length === 0}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Flag className="h-3.5 w-3.5" />
          Flag Submission for Review
        </button>
      </div>

      {/* Quality Summary Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Open Review Flags</div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">{openCount}</div>
          <div className="mt-1 text-xs text-red-700 font-medium">{highCount} high-severity alert(s)</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Mean Submission Quality</div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">{avgScore}%</div>
          <div className="mt-1 text-xs text-slate-500">Computed across {responses.length} synced submission(s)</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Verified Clean Submissions</div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {responses.filter((r) => r.status === 'verified' || r.status === 'synced').length}
          </div>
          <div className="mt-1 text-xs text-slate-500">Passed validation &amp; consistency checks</div>
        </div>
      </div>

      {/* Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          {(['open', 'resolved', 'all'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilterStatus(tab)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold capitalize transition-colors cursor-pointer ${
                filterStatus === tab
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <select
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value as 'all' | 'high' | 'medium' | 'low')}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
        >
          <option value="all">All Severities</option>
          <option value="high">High Severity</option>
          <option value="medium">Medium Severity</option>
          <option value="low">Low Severity</option>
        </select>
      </div>

      {/* Quality Flags Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="px-5 py-3">Flag &amp; Severity</th>
                <th className="px-4 py-3">Survey / Household</th>
                <th className="px-4 py-3">Enumerator</th>
                <th className="px-4 py-3">Diagnostic Finding</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredFlags.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-sm text-slate-500">
                    No data quality flags match the selected filter.
                  </td>
                </tr>
              ) : (
                filteredFlags.map((flag) => {
                  const matchedResp = responses.find((r) => r.id === flag.responseId) ?? null;
                  return (
                    <tr key={flag.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-1.5 text-xs font-semibold">
                          <ShieldAlert
                            className={`h-3.5 w-3.5 ${
                              flag.severity === 'high'
                                ? 'text-red-600'
                                : flag.severity === 'medium'
                                ? 'text-amber-600'
                                : 'text-slate-500'
                            }`}
                          />
                          <span className="capitalize text-slate-900">
                            {flag.flagType.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <div
                          className={`mt-0.5 text-[11px] font-semibold uppercase ${
                            flag.severity === 'high'
                              ? 'text-red-700'
                              : flag.severity === 'medium'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {flag.severity} severity
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="text-xs font-semibold text-slate-900">{flag.surveyTitle}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {flag.householdCode} · {flag.submissionUuid?.slice(0, 12)}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700">{flag.enumeratorName}</td>
                      <td className="px-4 py-3.5 text-xs text-slate-700 max-w-md">{flag.description}</td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          {matchedResp && (
                            <button
                              type="button"
                              onClick={() => setInspectResponse(matchedResp)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Inspect
                            </button>
                          )}
                          {flag.resolved ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Resolved
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={resolvingId === flag.id}
                              onClick={() => handleResolve(flag.id)}
                              className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                            >
                              Verify &amp; Resolve
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Response Answer Inspector Modal */}
      {inspectResponse && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Submission Inspection — {inspectResponse.householdCode}
                </h3>
                <p className="font-mono text-xs text-slate-500">
                  {inspectResponse.submissionUuid} · Quality {inspectResponse.qualityScore}% · Completion{' '}
                  {inspectResponse.completionPct}%
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectResponse(null)}
                className="text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto divide-y divide-slate-100">
              {inspectResponse.answers.map((a, idx) => (
                <div key={idx} className="py-3">
                  <div className="text-xs font-medium text-slate-500">{a.questionLabel}</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">{a.answerValue || '—'}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Manual Flag Submission Modal */}
      {showFlagModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleCreateFlag}
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Flag Submission for Administrative Review
                </h3>
                <p className="text-xs text-slate-500">
                  Mark suspicious, incomplete, or inconsistent responses for follow-up verification.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFlagModal(false)}
                className="text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Target Survey Submission *
                </label>
                <select
                  required
                  value={flagResponseId}
                  onChange={(e) => setFlagResponseId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select submission...</option>
                  {responses.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.householdCode} ({r.householdHead}) — {r.surveyTitle} · {r.qualityScore}%
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Flag Category</label>
                  <select
                    value={flagType}
                    onChange={(e) => setFlagType(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="manual_review">Manual Review</option>
                    <option value="inconsistent_answer">Inconsistent Answer</option>
                    <option value="duplicate_household">Duplicate Household</option>
                    <option value="missing_mandatory">Incomplete Data</option>
                    <option value="suspicious_speed">Suspicious Timing</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Severity</label>
                  <select
                    value={flagSeverity}
                    onChange={(e) => setFlagSeverity(e.target.value as 'low' | 'medium' | 'high')}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Diagnostic Finding / Review Notes *
                </label>
                <textarea
                  required
                  rows={3}
                  value={flagDescription}
                  onChange={(e) => setFlagDescription(e.target.value)}
                  placeholder="Describe why this submission requires supervisory audit..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowFlagModal(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingFlag}
                className="rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50 cursor-pointer"
              >
                {creatingFlag ? 'Flagging...' : 'Create Quality Flag'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
