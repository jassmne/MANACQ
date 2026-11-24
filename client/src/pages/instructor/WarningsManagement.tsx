import React, { useEffect, useState } from 'react';
import {
  Search,
  AlertTriangle,
  Plus,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Lock,
  Settings,
} from 'lucide-react';
import { apiRequest, formatDateTime } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { StatusBadge } from '../../components/StatusBadge';
import { Modal } from '../../components/Modal';

export const WarningsManagement: React.FC = () => {
  const { assignedLabs, refreshUser } = useAuth();
  const [students, setStudents] = useState<any[]>([]);
  const [policy, setPolicy] = useState<any>(null);
  const [canEditPolicy, setCanEditPolicy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // School-Wide Policy Settings Modal
  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [policyForm, setPolicyForm] = useState({
    restriction_threshold: 3,
    ban_threshold: 5,
    restriction_days: 7,
  });

  // Issue Warning Modal
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueForm, setIssueForm] = useState({
    student_id_code: '',
    lab_id: '',
    warning_type: 'Policy Violation',
    reason: '',
  });

  // Clear / Adjust Warning Modal
  const [resolveTarget, setResolveTarget] = useState<any>(null);
  const [resolveStatus, setResolveStatus] = useState<'Cleared' | 'Adjusted'>('Cleared');
  const [resolveReason, setResolveReason] = useState('');

  const flash = (type: 'ok' | 'err', text: string) => setNotice({ type, text });

  const loadWarnings = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      const data = await apiRequest(`/api/warnings/school-wide?${qs.toString()}`);
      setStudents(data.students || []);
      setPolicy(data.policy || null);
      setCanEditPolicy(Boolean(data.can_edit_policy));
      if (data.policy) {
        setPolicyForm({
          restriction_threshold: data.policy.restriction_threshold,
          ban_threshold: data.policy.ban_threshold,
          restriction_days: data.policy.restriction_days,
        });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWarnings();
  }, [statusFilter]);

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/api/warnings/policy', {
        method: 'PUT',
        body: JSON.stringify(policyForm),
      });
      flash('ok', res.message);
      setPolicyModalOpen(false);
      await loadWarnings();
      await refreshUser();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to update school-wide policy.');
    }
  };

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/api/warnings', {
        method: 'POST',
        body: JSON.stringify(issueForm),
      });
      flash('ok', res.message);
      setIssueOpen(false);
      setIssueForm({
        student_id_code: '',
        lab_id: assignedLabs[0] ? String(assignedLabs[0].id) : '',
        warning_type: 'Policy Violation',
        reason: '',
      });
      loadWarnings();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to issue warning.');
    }
  };

  const handleResolve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveTarget) return;
    try {
      const res = await apiRequest(`/api/warnings/${resolveTarget.id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ status: resolveStatus, clear_reason: resolveReason }),
      });
      flash('ok', res.message);
      setResolveTarget(null);
      setResolveReason('');
      loadWarnings();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not update warning.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Student Warnings (School-Wide)</h1>
          <p className="text-sm text-slate-500 mt-1">
            View school-wide warning counts &amp; eligibility across all CHMSU labs. You can issue, clear, or adjust warnings belonging to your assigned labs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEditPolicy && (
            <button
              onClick={() => setPolicyModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-sky-200 hover:bg-sky-50 text-sky-700 text-xs font-bold"
            >
              <Settings className="w-4 h-4" /> School-Wide Policy
            </button>
          )}
          <button
            disabled={assignedLabs.length === 0}
            onClick={() => {
              setIssueForm({
                student_id_code: '',
                lab_id: assignedLabs[0] ? String(assignedLabs[0].id) : '',
                warning_type: 'Policy Violation',
                reason: '',
              });
              setIssueOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-bold shadow-xs"
          >
            <Plus className="w-4 h-4" /> Issue Lab Warning
          </button>
        </div>
      </div>

      {policy && (
        <div className="p-4 rounded-2xl bg-sky-50/80 border border-sky-200 text-xs text-sky-950 flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
          <div>
            <strong>School-Wide Warning Enforcement:</strong> {policy.description}
          </div>
        </div>
      )}

      {notice && (
        <div
          className={`p-3.5 rounded-xl text-xs font-semibold flex items-center gap-2 ${
            notice.type === 'ok'
              ? 'bg-sky-50 text-sky-900 border border-sky-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          {notice.text}
        </div>
      )}

      {/* Search & Status Filter */}
      <div className="bg-white rounded-2xl border border-sky-100 p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadWarnings()}
            placeholder="Search student name, Student ID (e.g. 20240321), or section..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-sky-400"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white"
        >
          <option value="all">All Eligibility Statuses</option>
          <option value="Eligible">Eligible</option>
          <option value="Temporarily Restricted">Temporarily Restricted</option>
          <option value="Banned">Banned</option>
        </select>
        <button onClick={loadWarnings} className="px-4 py-2 rounded-xl bg-sky-500 text-white text-xs font-bold">
          Search
        </button>
      </div>

      {/* Students List */}
      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500">Loading school-wide student standing...</div>
      ) : students.length === 0 ? (
        <div className="bg-white rounded-2xl border border-sky-100 p-10 text-center text-sm text-slate-500">
          No students match your search.
        </div>
      ) : (
        <div className="space-y-4">
          {students.map((st) => (
            <div key={st.id} className="bg-white rounded-2xl border border-sky-100 overflow-hidden">
              <div className="px-5 py-4 bg-sky-50/40 border-b border-sky-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-base font-extrabold text-slate-900">{st.full_name}</span>
                    <span className="font-mono text-xs font-bold text-sky-700 bg-white px-2.5 py-0.5 rounded-md border border-sky-200">
                      {st.student_id}
                    </span>
                    <StatusBadge status={st.eligibility_status} />
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {st.program_section} • {st.email}
                  </div>
                </div>
                <div className="text-xs font-bold text-slate-700 bg-white px-3.5 py-2 rounded-xl border border-sky-100">
                  School-Wide Active Warnings: <span className="text-base text-rose-600 ml-1">{st.warning_count}</span>
                </div>
              </div>

              <div className="divide-y divide-slate-100">
                {st.warnings.length === 0 ? (
                  <div className="px-5 py-4 text-xs text-slate-400">Clean record — no warnings across any CHMSU lab.</div>
                ) : (
                  st.warnings.map((w: any) => (
                    <div key={w.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <StatusBadge status={w.status} />
                          <span className="text-xs font-bold text-sky-700">{w.lab_name}</span>
                          <span className="text-xs text-slate-500">• {w.warning_type}</span>
                          <span className="text-[11px] text-slate-400">• {formatDateTime(w.created_at)}</span>
                        </div>
                        <p className="text-xs text-slate-800 font-medium">{w.reason}</p>
                        {w.cleared_at && (
                          <p className="text-[11px] text-sky-700">
                            {w.status} by {w.cleared_by_name} ({formatDateTime(w.cleared_at)}) — {w.clear_reason}
                          </p>
                        )}
                      </div>

                      <div className="shrink-0">
                        {w.status === 'Active' ? (
                          w.can_manage ? (
                            <button
                              onClick={() => {
                                setResolveTarget({ ...w, student_name: st.full_name, student_code: st.student_id });
                                setResolveStatus('Cleared');
                                setResolveReason('');
                              }}
                              className="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-xs font-bold"
                            >
                              Clear / Adjust
                            </button>
                          ) : (
                            <span
                              title="Only an In-charge of the issuing lab can clear this warning"
                              className="inline-flex items-center gap-1 text-[11px] text-slate-400 font-medium"
                            >
                              <Lock className="w-3 h-3" /> Managed by {w.lab_code}
                            </span>
                          )
                        ) : (
                          <span className="text-xs text-slate-400">Resolved</span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Issue Warning Modal */}
      <Modal open={issueOpen} onClose={() => setIssueOpen(false)} title="Issue School-Wide Student Warning">
        <form onSubmit={handleIssue} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Student ID (e.g. 20240321)</label>
              <input
                required
                value={issueForm.student_id_code}
                onChange={(e) => setIssueForm({ ...issueForm, student_id_code: e.target.value })}
                placeholder="20240321"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Issuing Laboratory</label>
              <select
                required
                value={issueForm.lab_id}
                onChange={(e) => setIssueForm({ ...issueForm, lab_id: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {assignedLabs.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Warning Category</label>
            <select
              value={issueForm.warning_type}
              onChange={(e) => setIssueForm({ ...issueForm, warning_type: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white"
            >
              <option value="Overdue">Overdue Return</option>
              <option value="Damage">Equipment Damage / Negligence</option>
              <option value="Policy Violation">Laboratory Policy Violation</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Reason / Incident Details</label>
            <textarea
              rows={3}
              required
              value={issueForm.reason}
              onChange={(e) => setIssueForm({ ...issueForm, reason: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setIssueOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold">
              Issue Warning
            </button>
          </div>
        </form>
      </Modal>

      {/* Clear / Adjust Warning Modal */}
      <Modal
        open={Boolean(resolveTarget)}
        onClose={() => setResolveTarget(null)}
        title="Clear or Adjust Warning"
        subtitle={resolveTarget ? `${resolveTarget.student_name} (${resolveTarget.student_code}) • ${resolveTarget.lab_name}` : ''}
      >
        <form onSubmit={handleResolve} className="space-y-4">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>{resolveTarget?.reason}</span>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Resolution Action</label>
            <select
              value={resolveStatus}
              onChange={(e) => setResolveStatus(e.target.value as any)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white"
            >
              <option value="Cleared">Cleared (Remove from active warning count)</option>
              <option value="Adjusted">Adjusted (Excused / Settled with Lab In-charge)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Reason / Justification (Audit Logged)</label>
            <textarea
              rows={3}
              required
              value={resolveReason}
              onChange={(e) => setResolveReason(e.target.value)}
              placeholder="e.g., Equipment returned in good condition with valid excuse letter"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setResolveTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-sm font-bold">
              Confirm Update
            </button>
          </div>
        </form>
      </Modal>

      {/* School-Wide Warning Policy Settings Modal */}
      <Modal
        open={policyModalOpen}
        onClose={() => setPolicyModalOpen(false)}
        title="School-Wide Warning Policy Settings"
        subtitle="Applies uniformly across all CHMSU laboratories. Changes recalculate student eligibility immediately."
      >
        <form onSubmit={handleSavePolicy} className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Warnings Before Restriction
              </label>
              <input
                type="number"
                min={1}
                required
                value={policyForm.restriction_threshold}
                onChange={(e) => setPolicyForm({ ...policyForm, restriction_threshold: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Warnings Before Ban
              </label>
              <input
                type="number"
                min={2}
                required
                value={policyForm.ban_threshold}
                onChange={(e) => setPolicyForm({ ...policyForm, ban_threshold: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Restriction Days
              </label>
              <input
                type="number"
                min={1}
                required
                value={policyForm.restriction_days}
                onChange={(e) => setPolicyForm({ ...policyForm, restriction_days: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>

          <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-900">
            Updates to the school-wide warning policy are recorded in the system audit trail and immediately re-evaluate
            every student&apos;s borrowing eligibility.
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPolicyModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-sm font-bold">
              Save School-Wide Policy
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
