import React, { useState } from 'react';
import { MapPin, Plus, ShieldCheck, UserCheck, X } from 'lucide-react';
import { useFieldCollect } from '../context/FieldCollectContext';
import { apiRequest } from '../lib/api';
import type { UserRole } from '../types/fieldcollect';

export const EnumeratorTrackingView: React.FC = () => {
  const { authUser, team, activities, refreshAll, notify, isOnline } = useFieldCollect();
  const [showAddModal, setShowAddModal] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [assignedRegion, setAssignedRegion] = useState('Nalgonda East Cluster');
  const [role, setRole] = useState<UserRole>('enumerator');
  const [gpsConsentGranted, setGpsConsentGranted] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [updatingUserId, setUpdatingUserId] = useState<number | null>(null);

  const isAdmin = authUser?.role === 'admin';

  const handleUpdateUser = async (
    userId: number,
    patch: { role?: UserRole; isActive?: boolean; gpsConsentGranted?: boolean }
  ) => {
    if (!isOnline) {
      notify('Connect online to manage staff roles and account status.', 'error');
      return;
    }
    setUpdatingUserId(userId);
    try {
      await apiRequest(`/api/users/${userId}`, {
        method: 'PATCH',
        body: patch,
      });
      await refreshAll();
      notify('Team member settings updated.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update team member', 'error');
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      notify('Connect online to register field team members.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/enumerators', {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          assignedRegion: assignedRegion.trim(),
          role,
          gpsConsentGranted,
        },
      });
      await refreshAll();
      setFullName('');
      setEmail('');
      setPhone('');
      setShowAddModal(false);
      notify(`Registered ${fullName} (${role}) successfully.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to add team member', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-teal-700">Module 4 · Field Workforce Governance</p>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">
            Enumerator Tracking &amp; Activity History
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Monitor enumerator rosters, completion statistics, privacy-conscious GPS consent, and recent field activity.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Register Team Member
          </button>
        )}
      </div>

      {/* Team & Enumerator Performance Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Registered Staff &amp; Field Enumerators ({team.length})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="px-5 py-3">Staff Member</th>
                <th className="px-4 py-3">Role &amp; Code</th>
                <th className="px-4 py-3">Assigned Region</th>
                <th className="px-4 py-3">GPS Consent</th>
                <th className="px-4 py-3 text-right">Surveys</th>
                <th className="px-4 py-3 text-right">Avg Quality</th>
                <th className="px-4 py-3 text-right">Last Sync</th>
                {isAdmin && <th className="px-5 py-3 text-right">Account</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {team.map((m) => {
                const isSelf = authUser?.id === m.id;
                const busy = updatingUserId === m.id;
                return (
                  <tr key={m.id} className={`hover:bg-slate-50/60 ${!m.isActive ? 'opacity-60' : ''}`}>
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-slate-900">
                        {m.fullName}
                        {!m.isActive && (
                          <span className="ml-2 font-mono text-[11px] font-medium text-red-700">
                            Inactive
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">{m.email}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      {isAdmin && !isSelf ? (
                        <select
                          aria-label={`Role for ${m.fullName}`}
                          value={m.role}
                          disabled={busy || !isOnline}
                          onChange={(e) =>
                            handleUpdateUser(m.id, { role: e.target.value as UserRole })
                          }
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-800 cursor-pointer disabled:opacity-50"
                        >
                          <option value="enumerator">Enumerator</option>
                          <option value="researcher">Researcher</option>
                          <option value="admin">Admin</option>
                        </select>
                      ) : (
                        <div className="text-xs font-semibold text-slate-800 capitalize">{m.role}</div>
                      )}
                      {m.employeeCode && (
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500">{m.employeeCode}</div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-700">
                      {m.assignedRegion || m.organization}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      {m.role === 'enumerator' ? (
                        isAdmin ? (
                          <button
                            type="button"
                            disabled={busy || !isOnline}
                            onClick={() =>
                              handleUpdateUser(m.id, { gpsConsentGranted: !m.gpsConsentGranted })
                            }
                            className={`inline-flex items-center gap-1 font-medium cursor-pointer hover:underline disabled:opacity-50 ${
                              m.gpsConsentGranted ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            {m.gpsConsentGranted ? 'Authorized' : 'Pending Consent'}
                          </button>
                        ) : m.gpsConsentGranted ? (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <ShieldCheck className="h-3.5 w-3.5" /> Authorized
                          </span>
                        ) : (
                          <span className="text-amber-700 font-medium">Pending Consent</span>
                        )
                      ) : (
                        <span className="text-slate-400">N/A</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {m.completedSurveys ?? 0}
                      {(m.flaggedSurveys ?? 0) > 0 && (
                        <span className="text-red-700 ml-1">({m.flaggedSurveys} flagged)</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold text-slate-800 tabular-nums">
                      {m.avgQualityScore ?? 100}%
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-500 tabular-nums">
                      {m.lastSyncAt ? new Date(m.lastSyncAt).toLocaleString() : '—'}
                    </td>
                    {isAdmin && (
                      <td className="px-5 py-3.5 text-right">
                        {isSelf ? (
                          <span className="text-xs text-slate-400">Current User</span>
                        ) : (
                          <button
                            type="button"
                            disabled={busy || !isOnline}
                            onClick={() => handleUpdateUser(m.id, { isActive: !m.isActive })}
                            className={`text-xs font-semibold hover:underline cursor-pointer disabled:opacity-50 ${
                              m.isActive ? 'text-red-700' : 'text-teal-700'
                            }`}
                          >
                            {m.isActive ? 'Deactivate' : 'Reactivate'}
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Activity Timeline */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70">
          <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-teal-700" />
            Field Activity Timeline (enumerator_activity)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            GPS coordinates are recorded solely during authorized survey submissions and household registrations.
          </p>
        </div>

        <div className="divide-y divide-slate-100">
          {activities.map((a) => (
            <div key={a.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-900">
                  {a.userName}{' '}
                  <span className="font-mono font-normal text-slate-500">· {a.activityType}</span>
                </div>
                <p className="text-xs text-slate-700 mt-0.5">{a.description}</p>
              </div>
              <div className="text-right shrink-0 space-y-0.5">
                <div className="font-mono text-xs text-slate-500 tabular-nums">
                  {new Date(a.createdAt).toLocaleString()}
                </div>
                {a.gpsLatitude != null && a.gpsLongitude != null && (
                  <div className="inline-flex items-center gap-1 font-mono text-[11px] text-teal-700 tabular-nums">
                    <MapPin className="h-3 w-3" />
                    {a.gpsLatitude.toFixed(4)}, {a.gpsLongitude.toFixed(4)}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Register Enumerator / Researcher Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleAddStaff}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">Register Team Member</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Institutional Email *</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="enumerator">Enumerator</option>
                    <option value="researcher">Researcher</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Assigned Region / Unit *</label>
                <input
                  type="text"
                  required
                  value={assignedRegion}
                  onChange={(e) => setAssignedRegion(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <label className="flex items-start gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={gpsConsentGranted}
                  onChange={(e) => setGpsConsentGranted(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span>Staff signed privacy-conscious field GPS consent agreement.</span>
              </label>
            </div>
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                {submitting ? 'Registering...' : 'Register Staff'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
