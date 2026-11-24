import React, { useEffect, useState } from 'react';
import { XCircle, Users, Clock, CheckCircle2, AlertCircle } from 'lucide-react';
import { apiRequest, formatDateTime } from '../../lib/api';
import { BorrowRequest } from '../../types';
import { StatusBadge } from '../../components/StatusBadge';
import { Modal } from '../../components/Modal';

const STATUSES = [
  'all',
  'Pending',
  'Approved',
  'Released',
  'Issued',
  'Returned',
  'Rejected',
  'Unreleased',
  'Expired',
  'Overdue',
  'Cancelled',
];

export const MyRequests: React.FC = () => {
  const [requests, setRequests] = useState<BorrowRequest[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [cancelTarget, setCancelTarget] = useState<BorrowRequest | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadRequests = async () => {
    setLoading(true);
    try {
      const qs = statusFilter !== 'all' ? `?status=${encodeURIComponent(statusFilter)}` : '';
      const data = await apiRequest(`/api/requests/my${qs}`);
      setRequests(data.requests || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRequests();
  }, [statusFilter]);

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setNotice(null);
    try {
      const res = await apiRequest(`/api/requests/${cancelTarget.id}/cancel`, { method: 'POST' });
      setNotice({ type: 'ok', text: res.message });
      setCancelTarget(null);
      loadRequests();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Cancellation failed.' });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">My Requests</h1>
        <p className="text-sm text-slate-500 mt-1">
          Track all your equipment borrow requests and consumable requests. You may cancel any Pending request.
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

      {/* Status Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {STATUSES.map((s) => (
          <button
            key={s}
            onClick={() => setStatusFilter(s)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
              statusFilter === s
                ? 'bg-blue-700 text-white border-blue-700 shadow-sm'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-blue-50'
            }`}
          >
            {s === 'all' ? 'All Statuses' : s}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading your requests...</div>
        ) : requests.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">No requests found for the selected status.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="text-left px-5 py-3.5 font-bold">Request / Item</th>
                  <th className="text-left px-4 py-3.5 font-bold">Laboratory</th>
                  <th className="text-left px-4 py-3.5 font-bold">Schedule &amp; Deadlines</th>
                  <th className="text-left px-4 py-3.5 font-bold">Status &amp; Handling</th>
                  <th className="text-right px-5 py-3.5 font-bold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {requests.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-blue-800">{r.request_code}</span>
                        <StatusBadge status={r.request_type} />
                      </div>
                      <div className="font-bold text-slate-900 mt-1">
                        {r.item_name} <span className="text-slate-500 font-normal">× {r.quantity} {r.item_unit}</span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">{r.purpose}</div>
                      {Boolean(r.is_group_request) && (
                        <div className="inline-flex items-center gap-1 mt-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md">
                          <Users className="w-3 h-3" /> Group: {r.group_section} • {r.group_subject}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <div className="font-semibold text-slate-800">{r.lab_name}</div>
                      <div className="text-xs text-slate-500">
                        {r.lab_building} • {r.lab_room}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-xs space-y-1">
                      {r.session_label && (
                        <div className="font-semibold text-sky-700">{r.session_label}</div>
                      )}
                      {r.window_start && r.window_end ? (
                        <div className="flex items-center gap-1 text-slate-700">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          <strong>{formatDateTime(r.window_start)}</strong> –{' '}
                          {new Date(r.window_end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      ) : (
                        <div className="text-slate-500">Consumable (No schedule/return)</div>
                      )}
                      {r.status === 'Approved' && r.pickup_expires_at && (
                        <div className="text-amber-700 font-semibold">
                          Grace expires: {formatDateTime(r.pickup_expires_at)}
                        </div>
                      )}
                      {r.return_deadline_at && (
                        <div className={r.status === 'Overdue' ? 'text-rose-700 font-bold' : 'text-sky-700 font-medium'}>
                          Return by: {formatDateTime(r.return_deadline_at)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <StatusBadge status={r.status} />
                      {r.handled_by_name && (
                        <div className="text-[11px] text-slate-500 mt-1">Handled by {r.handled_by_name}</div>
                      )}
                      {r.rejection_reason && (
                        <div className="text-[11px] text-rose-700 mt-1 max-w-xs">Note: {r.rejection_reason}</div>
                      )}
                    </td>
                    <td className="px-5 py-4 text-right">
                      {r.status === 'Pending' ? (
                        <button
                          onClick={() => setCancelTarget(r)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold border border-rose-200 transition"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Cancel
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title="Cancel Pending Request"
        subtitle={cancelTarget?.request_code}
      >
        <p className="text-sm text-slate-600">
          Are you sure you want to cancel your pending request for{' '}
          <strong className="text-slate-900">{cancelTarget?.item_name}</strong> ({cancelTarget?.quantity}{' '}
          {cancelTarget?.item_unit})?
        </p>
        <div className="flex justify-end gap-2 mt-6">
          <button
            onClick={() => setCancelTarget(null)}
            className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600"
          >
            Keep Request
          </button>
          <button
            onClick={handleConfirmCancel}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold"
          >
            Yes, Cancel Request
          </button>
        </div>
      </Modal>
    </div>
  );
};
