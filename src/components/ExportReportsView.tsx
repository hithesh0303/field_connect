import React, { useMemo, useState } from 'react';
import { Download, Eye, FileSpreadsheet, FileText, Flag, Search, X } from 'lucide-react';
import { useFieldCollect } from '../context/FieldCollectContext';
import { apiRequest } from '../lib/api';
import {
  exportResponsesToCSV,
  exportResponsesToExcel,
  exportResponsesToPDF,
} from '../lib/exporters';
import type { SurveyResponseDTO } from '../types/fieldcollect';

export const ExportReportsView: React.FC = () => {
  const { responses, surveys, isOnline, refreshAll, notify } = useFieldCollect();
  const [search, setSearch] = useState('');
  const [surveyFilter, setSurveyFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'newest' | 'quality_desc' | 'quality_asc'>('newest');
  const [selectedResponse, setSelectedResponse] = useState<SurveyResponseDTO | null>(null);
  const [flagOpen, setFlagOpen] = useState(false);
  const [flagReason, setFlagReason] = useState('');
  const [flagSeverity, setFlagSeverity] = useState<'low' | 'medium' | 'high'>('medium');
  const [submittingFlag, setSubmittingFlag] = useState(false);

  const handleFlagSelected = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedResponse || !flagReason.trim()) return;
    if (!isOnline) {
      notify('Connect online to flag responses for review.', 'error');
      return;
    }
    setSubmittingFlag(true);
    try {
      await apiRequest('/api/quality/flags', {
        method: 'POST',
        body: {
          responseId: selectedResponse.id,
          flagType: 'manual_review',
          severity: flagSeverity,
          description: flagReason.trim(),
        },
      });
      await refreshAll();
      setFlagOpen(false);
      setFlagReason('');
      setSelectedResponse(null);
      notify(`Flagged submission ${selectedResponse.submissionUuid.slice(0, 12)} for audit review.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to flag response', 'error');
    } finally {
      setSubmittingFlag(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = responses.filter((r) => {
      if (surveyFilter !== 'all' && String(r.surveyId) !== surveyFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.submissionUuid.toLowerCase().includes(q) ||
        r.householdCode.toLowerCase().includes(q) ||
        r.householdHead.toLowerCase().includes(q) ||
        r.enumeratorName.toLowerCase().includes(q) ||
        r.district.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'quality_desc') return b.qualityScore - a.qualityScore;
      if (sortBy === 'quality_asc') return a.qualityScore - b.qualityScore;
      return b.submittedAt.localeCompare(a.submittedAt);
    });
  }, [responses, search, surveyFilter, statusFilter, sortBy]);

  const handleExport = (format: 'csv' | 'xlsx' | 'pdf') => {
    if (filtered.length === 0) {
      notify('No matching survey responses to export.', 'info');
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'csv') {
      exportResponsesToCSV(filtered, `fieldcollect-responses-${stamp}.csv`);
      notify(`Exported ${filtered.length} record(s) to CSV.`, 'success');
    } else if (format === 'xlsx') {
      exportResponsesToExcel(filtered, `fieldcollect-dataset-${stamp}.xlsx`);
      notify(`Exported ${filtered.length} record(s) to multi-sheet Excel workbook.`, 'success');
    } else {
      exportResponsesToPDF(
        filtered,
        'FieldCollect Household Survey & Quality Report',
        `fieldcollect-report-${stamp}.pdf`
      );
      notify(`Generated PDF report for ${filtered.length} record(s).`, 'success');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-teal-700">Module 4 · Research Datasets &amp; Reports</p>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">
            Survey Responses, Search &amp; Multi-Format Export
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Filter, sort, inspect full household answers, and export datasets to CSV, Excel (.xlsx), or print-ready PDF reports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
            Export Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            <FileText className="h-3.5 w-3.5" />
            Generate PDF Report
          </button>
        </div>
      </div>

      {/* Search, Filter & Sort Toolbar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-5 relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search household, UUID, district, or enumerator..."
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <select
          value={surveyFilter}
          onChange={(e) => setSurveyFilter(e.target.value)}
          className="lg:col-span-3 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="all">All Surveys</option>
          {surveys
            .filter((s) => !s.isTemplate)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} — {s.title}
              </option>
            ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="lg:col-span-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="verified">Verified</option>
          <option value="synced">Synced</option>
          <option value="flagged">Flagged</option>
          <option value="conflict">Conflict</option>
        </select>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'newest' | 'quality_desc' | 'quality_asc')}
          className="lg:col-span-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="newest">Sort: Newest First</option>
          <option value="quality_desc">Quality: High to Low</option>
          <option value="quality_asc">Quality: Low to High</option>
        </select>
      </div>

      {/* Responses Data Grid */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="px-5 py-3">Submission &amp; Survey</th>
                <th className="px-4 py-3">Household</th>
                <th className="px-4 py-3">Enumerator</th>
                <th className="px-4 py-3 text-right">Completion</th>
                <th className="px-4 py-3 text-right">Quality</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-5 py-3 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-sm text-slate-500">
                    No responses match the active search and filters.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-slate-900">{r.surveyTitle}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {r.submissionUuid.slice(0, 14)} · v{r.surveyVersionNumber} ·{' '}
                        {new Date(r.submittedAt).toLocaleDateString()}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="text-xs font-semibold text-slate-800">{r.householdHead}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {r.householdCode} · {r.district}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-700">{r.enumeratorName}</td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">
                      {r.completionPct}%
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold tabular-nums">
                      {r.qualityScore}/100
                    </td>
                    <td className="px-4 py-3.5 text-xs font-semibold capitalize">
                      <span
                        className={
                          r.status === 'verified' || r.status === 'synced'
                            ? 'text-emerald-700'
                            : r.status === 'conflict'
                            ? 'text-red-700'
                            : 'text-amber-700'
                        }
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedResponse(r)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Details
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Response Detail Modal */}
      {selectedResponse && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  {selectedResponse.surveyTitle}
                </h3>
                <p className="font-mono text-xs text-slate-500">
                  {selectedResponse.submissionUuid} · {selectedResponse.householdCode} · Quality{' '}
                  {selectedResponse.qualityScore}/100
                </p>
              </div>
                  <button
                type="button"
                onClick={() => {
                  setSelectedResponse(null);
                  setFlagOpen(false);
                  setFlagReason('');
                }}
                className="text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4">
              {selectedResponse.gpsLatitude != null && selectedResponse.gpsLongitude != null && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 font-mono text-xs text-slate-700">
                  GPS Pin: {selectedResponse.gpsLatitude.toFixed(6)},{' '}
                  {selectedResponse.gpsLongitude.toFixed(6)} (±{selectedResponse.gpsAccuracy ?? '—'}m)
                </div>
              )}

              {flagOpen && (
                <form
                  onSubmit={handleFlagSelected}
                  className="rounded-lg border border-amber-200 bg-amber-50/60 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900">
                      Flag Submission for Quality Audit
                    </span>
                    <select
                      value={flagSeverity}
                      onChange={(e) => setFlagSeverity(e.target.value as 'low' | 'medium' | 'high')}
                      className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                    >
                      <option value="high">High Severity</option>
                      <option value="medium">Medium Severity</option>
                      <option value="low">Low Severity</option>
                    </select>
                  </div>
                  <textarea
                    required
                    rows={2}
                    value={flagReason}
                    onChange={(e) => setFlagReason(e.target.value)}
                    placeholder="Enter reason for flagging this household submission..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setFlagOpen(false)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submittingFlag}
                      className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50 cursor-pointer"
                    >
                      {submittingFlag ? 'Submitting...' : 'Confirm Flag'}
                    </button>
                  </div>
                </form>
              )}

              <div className="divide-y divide-slate-100">
                {selectedResponse.answers.map((a, idx) => (
                  <div key={idx} className="py-3">
                    <div className="text-xs text-slate-500">{a.questionLabel}</div>
                    <div className="mt-1 text-sm font-semibold text-slate-900">{a.answerValue || '—'}</div>
                    {a.attachmentDataUrl && (
                      <img
                        src={a.attachmentDataUrl}
                        alt={a.questionLabel}
                        className="mt-2 h-32 rounded-lg border border-slate-200 object-cover"
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setFlagOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 hover:text-amber-950 cursor-pointer"
              >
                <Flag className="h-3.5 w-3.5" />
                {flagOpen ? 'Hide Flag Form' : 'Flag Submission for Review'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedResponse(null);
                  setFlagOpen(false);
                  setFlagReason('');
                }}
                className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
