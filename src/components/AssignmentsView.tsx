import React, { useState } from 'react';
import { Calendar, Plus } from 'lucide-react';
import { useFieldCollect } from '../context/FieldCollectContext';
import { apiRequest } from '../lib/api';

export const AssignmentsView: React.FC = () => {
  const { surveys, team, assignments, refreshAll, notify, isOnline } = useFieldCollect();
  const [surveyId, setSurveyId] = useState<string>(String(surveys.find((s) => !s.isTemplate)?.id ?? ''));
  const [enumeratorUserId, setEnumeratorUserId] = useState<string>(
    String(team.find((t) => t.role === 'enumerator')?.id ?? team[0]?.id ?? '')
  );
  const [targetRegion, setTargetRegion] = useState('Nalgonda South Cluster');
  const [targetCount, setTargetCount] = useState(20);
  const [dueDate, setDueDate] = useState(
    new Date(Date.now() + 14 * 86400 * 1000).toISOString().slice(0, 10)
  );
  const [submitting, setSubmitting] = useState(false);
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  const handleStatusChange = async (
    assignmentId: number,
    nextStatus: 'assigned' | 'in_progress' | 'completed'
  ) => {
    if (!isOnline) {
      notify('Connect online to update assignment status.', 'error');
      return;
    }
    setUpdatingId(assignmentId);
    try {
      await apiRequest(`/api/assignments/${assignmentId}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      await refreshAll();
      notify(`Assignment status updated to ${nextStatus.replace('_', ' ')}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Status update failed', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      notify('Connect online to dispatch new survey assignments.', 'error');
      return;
    }
    if (!surveyId || !enumeratorUserId || !targetRegion.trim()) {
      notify('Select a survey, enumerator, and target region.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/assignments', {
        method: 'POST',
        body: {
          surveyId: Number(surveyId),
          enumeratorUserId: Number(enumeratorUserId),
          targetRegion: targetRegion.trim(),
          targetCount: Number(targetCount),
          dueDate,
        },
      });
      await refreshAll();
      notify('Survey assigned to enumerator successfully.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Assignment failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <p className="text-xs font-medium text-teal-700">Module 1 · Field Dispatch</p>
        <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">Survey Assignments</h1>
        <p className="mt-1 text-sm text-slate-600">
          Assign published survey versions to field enumerators with regional household targets and due dates.
        </p>
      </div>

      {/* Create Assignment Form */}
      <form
        onSubmit={handleAssign}
        className="rounded-xl border border-slate-200 bg-white p-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
      >
        <div className="md:col-span-3">
          <label className="block text-xs font-medium text-slate-700 mb-1">Published Survey</label>
          <select
            value={surveyId}
            onChange={(e) => setSurveyId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="">Select survey...</option>
            {surveys
              .filter((s) => !s.isTemplate)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.title} (v{s.currentVersion})
                </option>
              ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <label className="block text-xs font-medium text-slate-700 mb-1">Field Enumerator</label>
          <select
            value={enumeratorUserId}
            onChange={(e) => setEnumeratorUserId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="">Select staff member...</option>
            {team.map((m) => (
              <option key={m.id} value={m.id}>
                {m.fullName} ({m.role})
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <label className="block text-xs font-medium text-slate-700 mb-1">Target Region</label>
          <input
            type="text"
            value={targetRegion}
            onChange={(e) => setTargetRegion(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            placeholder="District / Cluster"
          />
        </div>

        <div className="md:col-span-1">
          <label className="block text-xs font-medium text-slate-700 mb-1">Quota</label>
          <input
            type="number"
            min={1}
            max={500}
            value={targetCount}
            onChange={(e) => setTargetCount(Number(e.target.value))}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
          />
        </div>

        <div className="md:col-span-2">
          <label className="block text-xs font-medium text-slate-700 mb-1">Due Date</label>
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
          />
        </div>

        <div className="md:col-span-1">
          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Assign
          </button>
        </div>
      </form>

      {/* Assignments Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="px-5 py-3">Survey Instrument</th>
                <th className="px-4 py-3">Assigned Enumerator</th>
                <th className="px-4 py-3">Target Region</th>
                <th className="px-4 py-3 text-right">Completed / Quota</th>
                <th className="px-4 py-3">Due Date</th>
                <th className="px-5 py-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {assignments.map((a) => {
                const pct = Math.min(100, Math.round((a.completedCount / Math.max(1, a.targetCount)) * 100));
                return (
                  <tr key={a.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-slate-900">{a.surveyTitle}</div>
                      <div className="font-mono text-xs text-slate-500">{a.surveyCode}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-slate-800">{a.enumeratorName}</div>
                      <div className="text-xs text-slate-500">{a.enumeratorEmail}</div>
                    </td>
                    <td className="px-4 py-3.5 text-slate-700">{a.targetRegion}</td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {a.completedCount} / {a.targetCount} ({pct}%)
                      </div>
                      <div className="mt-1 h-1.5 w-28 ml-auto rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full bg-teal-600 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-slate-600 tabular-nums">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-slate-400" />
                        {a.dueDate}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <select
                        aria-label={`Status for ${a.surveyCode}`}
                        value={a.status}
                        disabled={updatingId === a.id || !isOnline}
                        onChange={(e) =>
                          handleStatusChange(
                            a.id,
                            e.target.value as 'assigned' | 'in_progress' | 'completed'
                          )
                        }
                        className={`rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                          a.status === 'completed'
                            ? 'text-emerald-700'
                            : a.status === 'in_progress'
                            ? 'text-teal-700'
                            : 'text-amber-700'
                        }`}
                      >
                        <option value="assigned">Assigned</option>
                        <option value="in_progress">In Progress</option>
                        <option value="completed">Completed</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
