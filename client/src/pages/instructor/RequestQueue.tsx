import React, { useEffect, useState } from 'react';
import {
  Check,
  X,
  PackageCheck,
  Undo2,
  AlertTriangle,
  IdCard,
  Users,
  Search,
  CheckCircle2,
  AlertCircle,
  UserCheck,
} from 'lucide-react';
import { apiRequest, formatDateTime } from '../../lib/api';
import { BorrowRequest } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { StatusBadge } from '../../components/StatusBadge';
import { Modal } from '../../components/Modal';

export const RequestQueue: React.FC = () => {
  const { assignedLabs } = useAuth();
  const [requests, setRequests] = useState<BorrowRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [labFilter, setLabFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // FCFS Warning confirmation modal when approving out of order
  const [fcfsApproveTarget, setFcfsApproveTarget] = useState<BorrowRequest | null>(null);

  // Reject Modal
  const [rejectTarget, setRejectTarget] = useState<BorrowRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Release / Issue Modal (with physical Student ID verification!)
  const [releaseTarget, setReleaseTarget] = useState<BorrowRequest | null>(null);
  const [idVerified, setIdVerified] = useState(false);
  const [releaseNotes, setReleaseNotes] = useState('');

  // Unrelease Modal
  const [unreleaseTarget, setUnreleaseTarget] = useState<BorrowRequest | null>(null);
  const [unreleaseReason, setUnreleaseReason] = useState('Student did not pick up item within scheduled slot');

  const flash = (type: 'ok' | 'err', text: string) => setNotice({ type, text });

  const loadQueue = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (labFilter) qs.set('lab_id', labFilter);
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiRequest(`/api/requests/queue?${qs.toString()}`);
      setRequests(res.requests || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQueue();
  }, [labFilter, statusFilter]);

  const executeApprove = async (req: BorrowRequest) => {
    try {
      const res = await apiRequest(`/api/requests/${req.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ version: req.version }),
      });
      flash('ok', res.message);
      setFcfsApproveTarget(null);
      loadQueue();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Approval failed.');
      loadQueue();
    }
  };

  const handleClickApprove = (req: BorrowRequest) => {
    if ((req.earlier_pending_count || 0) > 0) {
      setFcfsApproveTarget(req);
    } else {
      executeApprove(req);
    }
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    try {
      const res = await apiRequest(`/api/requests/${rejectTarget.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason, version: rejectTarget.version }),
      });
      flash('ok', res.message);
      setRejectTarget(null);
      setRejectReason('');
      loadQueue();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Rejection failed.');
      loadQueue();
    }
  };

  const handleRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!releaseTarget) return;
    try {
      const res = await apiRequest(`/api/requests/${releaseTarget.id}/release`, {
        method: 'POST',
        body: JSON.stringify({
          student_id_verified: idVerified,
          release_notes: releaseNotes,
          version: releaseTarget.version,
        }),
      });
      flash('ok', res.message);
      setReleaseTarget(null);
      setIdVerified(false);
      setReleaseNotes('');
      loadQueue();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Release failed.');
      loadQueue();
    }
  };

  const handleUnrelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unreleaseTarget) return;
    try {
      const res = await apiRequest(`/api/requests/${unreleaseTarget.id}/unrelease`, {
        method: 'POST',
        body: JSON.stringify({ reason: unreleaseReason, version: unreleaseTarget.version }),
      });
      flash('ok', res.message);
      setUnreleaseTarget(null);
      loadQueue();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unrelease failed.');
      loadQueue();
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Request Processing Queue</h1>
        <p className="text-sm text-slate-500 mt-1">
          First-come, first-served queue for your assigned labs. Confirm the student&apos;s physical CHMSU Student ID on pickup.
        </p>
      </div>

      {notice && (
        <div
          className={`p-3.5 rounded-xl text-xs font-semibold flex items-center gap-2 ${
            notice.type === 'ok'
              ? 'bg-blue-50 text-blue-900 border border-blue-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          {notice.text}
        </div>
      )}

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadQueue()}
            placeholder="Search request code, student name, ID (20240321), or item..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-600"
          />
        </div>
        <select
          value={labFilter}
          onChange={(e) => setLabFilter(e.target.value)}
          className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white"
        >
          <option value="">All Assigned Labs</option>
          {assignedLabs.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white"
        >
          <option value="all">All Statuses</option>
          <option value="Pending">Pending</option>
          <option value="Approved">Approved (Reserved)</option>
          <option value="Released">Released</option>
          <option value="Issued">Issued (Consumables)</option>
          <option value="Overdue">Overdue</option>
          <option value="Returned">Returned</option>
          <option value="Rejected">Rejected</option>
          <option value="Unreleased">Unreleased</option>
          <option value="Expired">Expired</option>
        </select>
        <button onClick={loadQueue} className="px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold">
          Refresh
        </button>
      </div>

      {/* Queue Cards */}
      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500">Loading request queue...</div>
      ) : requests.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          No requests match the selected filters.
        </div>
      ) : (
        <div className="space-y-3">
          {requests.map((r) => (
            <div key={r.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              {/* FCFS Warning Banner */}
              {r.status === 'Pending' && (r.earlier_pending_count || 0) > 0 && (
                <div className="mb-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    <strong>First-Come, First-Served Alert:</strong> There {r.earlier_pending_count === 1 ? 'is' : 'are'}{' '}
                    <strong>{r.earlier_pending_count}</strong> earlier pending request(s) for{' '}
                    <strong>{r.item_name}</strong>: {r.earlier_request_codes?.join(', ')}.
                  </span>
                </div>
              )}

              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div className="space-y-1.5 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-extrabold text-blue-800 bg-blue-50 px-2.5 py-0.5 rounded-md border border-blue-200">
                      {r.request_code}
                    </span>
                    <StatusBadge status={r.status} />
                    <StatusBadge status={r.request_type} />
                    <span className="text-xs font-semibold text-slate-500">{r.lab_name}</span>
                  </div>

                  <div className="text-base font-extrabold text-slate-900">
                    {r.item_name}{' '}
                    <span className="text-sky-600">
                      × {r.quantity} {r.item_unit}
                    </span>
                    <span className="text-xs font-normal text-slate-500 ml-2">
                      ({r.request_type === 'equipment' ? 'Slot Avail' : 'Stock Avail'}:{' '}
                      {r.slot_available_qty ?? r.item_available_qty} {r.item_unit})
                    </span>
                  </div>

                  {r.session_label && (
                    <div className="text-xs font-semibold text-sky-700 bg-sky-50 inline-block px-2.5 py-0.5 rounded-lg border border-sky-100">
                      Session: {r.session_label}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                      <IdCard className="w-3.5 h-3.5 text-blue-700" />
                      {r.student_name} (<span className="font-mono text-blue-800">{r.student_code}</span>) • {r.program_section}
                    </span>
                    <span>
                      School-Wide Standing:{' '}
                      <StatusBadge status={r.student_eligibility || 'Eligible'} className="ml-1" /> ({r.student_warning_count}{' '}
                      warnings)
                    </span>
                  </div>

                  <div className="text-xs text-slate-600">
                    <strong>Purpose:</strong> {r.purpose}
                    {Boolean(r.is_group_request) && (
                      <span className="ml-2 inline-flex items-center gap-1 text-indigo-700 font-semibold bg-indigo-50 px-2 py-0.5 rounded-md">
                        <Users className="w-3 h-3" /> Group: {r.group_section} • {r.group_subject}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 pt-1">
                    <span>Queued: {formatDateTime(r.created_at)}</span>
                    {r.window_start && r.window_end && (
                      <span>
                        Window: {formatDateTime(r.window_start)} – {new Date(r.window_end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    )}
                    {r.pickup_expires_at && r.status === 'Approved' && (
                      <span className="text-amber-800 font-semibold">
                        Grace expires: {formatDateTime(r.pickup_expires_at)}
                      </span>
                    )}
                    {r.return_deadline_at && (
                      <span className="text-sky-700 font-semibold">
                        Return deadline (+buffer): {formatDateTime(r.return_deadline_at)}
                      </span>
                    )}
                  </div>

                  {/* Concurrency / Handled By indicator */}
                  {r.handled_by_name && (
                    <div className="inline-flex items-center gap-1.5 mt-1 px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-semibold text-slate-700">
                      <UserCheck className="w-3.5 h-3.5 text-blue-700" />
                      Handled by {r.handled_by_name} {r.handled_at ? `(${formatDateTime(r.handled_at)})` : ''}
                      {Boolean(r.student_id_verified) && ' • Student ID Confirmed'}
                    </div>
                  )}
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {r.status === 'Pending' && (
                    <>
                      <button
                        onClick={() => handleClickApprove(r)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-bold shadow-xs"
                      >
                        <Check className="w-4 h-4" />
                        {r.request_type === 'consumable' ? 'Approve & Issue Stock' : 'Approve & Reserve Slot'}
                      </button>
                      <button
                        onClick={() => {
                          setRejectTarget(r);
                          setRejectReason('');
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold"
                      >
                        <X className="w-4 h-4" /> Reject
                      </button>
                    </>
                  )}

                  {r.status === 'Approved' && (
                    <>
                      <button
                        onClick={() => {
                          setReleaseTarget(r);
                          setIdVerified(false);
                          setReleaseNotes('');
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold shadow-sm"
                      >
                        <PackageCheck className="w-4 h-4" />
                        {r.request_type === 'consumable' ? 'Verify ID & Issue' : 'Verify ID & Release'}
                      </button>
                      <button
                        onClick={() => setUnreleaseTarget(r)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                      >
                        <Undo2 className="w-4 h-4" /> Unrelease
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* FCFS Override Confirmation */}
      <Modal
        open={Boolean(fcfsApproveTarget)}
        onClose={() => setFcfsApproveTarget(null)}
        title="First-Come, First-Served Warning"
        subtitle={fcfsApproveTarget?.request_code}
      >
        <div className="space-y-4 text-sm text-slate-700">
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs">
            There are earlier pending requests for <strong>{fcfsApproveTarget?.item_name}</strong>:{' '}
            <strong>{fcfsApproveTarget?.earlier_request_codes?.join(', ')}</strong>.
          </div>
          <p>Do you still want to approve this later request ahead of the queue?</p>
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setFcfsApproveTarget(null)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
            >
              Cancel (Follow FCFS)
            </button>
            <button
              onClick={() => fcfsApproveTarget && executeApprove(fcfsApproveTarget)}
              className="px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold"
            >
              Proceed &amp; Approve
            </button>
          </div>
        </div>
      </Modal>

      {/* Reject Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject Request"
        subtitle={`${rejectTarget?.request_code} • ${rejectTarget?.item_name}`}
      >
        <form onSubmit={handleReject} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Reason for Rejection (Required)</label>
            <textarea
              rows={3}
              required
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g., Equipment reserved for scheduled laboratory exam / Insufficient justification"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRejectTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold">
              Confirm Rejection
            </button>
          </div>
        </form>
      </Modal>

      {/* Release / Issue with Physical Student ID Verification */}
      <Modal
        open={Boolean(releaseTarget)}
        onClose={() => setReleaseTarget(null)}
        title={releaseTarget?.request_type === 'consumable' ? 'Confirm Student ID & Issue Consumables' : 'Confirm Student ID & Release Equipment'}
        subtitle={releaseTarget?.request_code}
      >
        {releaseTarget && (
          <form onSubmit={handleRelease} className="space-y-4">
            <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 space-y-1.5 text-sm">
              <div className="text-xs font-bold uppercase tracking-wider text-blue-700">Student Identity Check</div>
              <div className="font-extrabold text-blue-950 text-base">{releaseTarget.student_name}</div>
              <div className="text-xs text-slate-700">
                Registered Student ID:{' '}
                <span className="font-mono font-extrabold text-blue-900 bg-white px-2.5 py-0.5 rounded border border-blue-300 text-sm">
                  {releaseTarget.student_code}
                </span>
              </div>
              <div className="text-xs text-slate-600">
                Item: <strong>{releaseTarget.item_name}</strong> × {releaseTarget.quantity} {releaseTarget.item_unit}
              </div>
              {releaseTarget.request_type === 'consumable' && (
                <div className="text-xs text-indigo-800 font-semibold pt-1">
                  Note: Issuing consumables permanently deducts stock (no return expected).
                </div>
              )}
            </div>

            <label className="flex items-start gap-2.5 p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer text-xs font-bold text-slate-800">
              <input
                type="checkbox"
                required
                checked={idVerified}
                onChange={(e) => setIdVerified(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I have physically inspected the student&apos;s CHMSU ID card and confirmed it matches Student ID{' '}
                <span className="font-mono text-blue-800">{releaseTarget.student_code}</span> ({releaseTarget.student_name}).
              </span>
            </label>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Release / Handoff Notes (Optional)</label>
              <input
                value={releaseNotes}
                onChange={(e) => setReleaseNotes(e.target.value)}
                placeholder="e.g., Unit #04 inspected in good condition with probes included"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReleaseTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
                Cancel
              </button>
              <button
                type="submit"
                disabled={!idVerified}
                className="px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white text-sm font-bold"
              >
                {releaseTarget.request_type === 'consumable' ? 'Issue Consumables' : 'Release Equipment'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Unrelease Modal */}
      <Modal
        open={Boolean(unreleaseTarget)}
        onClose={() => setUnreleaseTarget(null)}
        title="Mark Reservation as Unreleased"
        subtitle={`${unreleaseTarget?.request_code} — Reserved stock will be automatically restored.`}
      >
        <form onSubmit={handleUnrelease} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Reason</label>
            <input
              required
              value={unreleaseReason}
              onChange={(e) => setUnreleaseReason(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setUnreleaseTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-slate-800 text-white text-sm font-bold">
              Confirm Unrelease
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
