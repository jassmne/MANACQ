import React, { useEffect, useState } from 'react';
import { apiRequest, formatDateTime } from '../../lib/api';
import { BorrowRequest } from '../../types';
import { StatusBadge } from '../../components/StatusBadge';

const FILTERS = ['All', 'Returned', 'Not Yet Returned', 'Overdue'] as const;

export const BorrowingHistory: React.FC = () => {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const [records, setRecords] = useState<BorrowRequest[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const qs = filter === 'All' ? '' : `?history_filter=${encodeURIComponent(filter)}`;
    apiRequest(`/api/requests/my${qs}`)
      .then((d) => setRecords(d.requests || []))
      .finally(() => setLoading(false));
  }, [filter]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">My Borrowing History</h1>
        <p className="text-sm text-slate-500 mt-1">
          Complete record of your borrowed equipment and issued consumables across CHMSU laboratories.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-4 py-2 rounded-xl text-xs font-bold border transition ${
              filter === f
                ? 'bg-blue-700 text-white border-blue-700 shadow-sm'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-blue-50'
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading borrowing history...</div>
        ) : records.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">No borrowing records match this filter.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="text-left px-5 py-3.5 font-bold">Ref. Code</th>
                  <th className="text-left px-4 py-3.5 font-bold">Item &amp; Quantity</th>
                  <th className="text-left px-4 py-3.5 font-bold">Laboratory</th>
                  <th className="text-left px-4 py-3.5 font-bold">Return Progress</th>
                  <th className="text-left px-4 py-3.5 font-bold">Return Deadline</th>
                  <th className="text-left px-5 py-3.5 font-bold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3.5 font-mono text-xs font-bold text-blue-800">{r.request_code}</td>
                    <td className="px-4 py-3.5">
                      <div className="font-bold text-slate-900">{r.item_name}</div>
                      <div className="text-xs text-slate-500">
                        {r.quantity} {r.item_unit} • {r.request_type === 'consumable' ? 'Consumable (No return)' : 'Equipment'}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-700">
                      <div className="font-semibold">{r.lab_name}</div>
                      <div className="text-slate-500">{r.handled_by_name ? `In-charge: ${r.handled_by_name}` : ''}</div>
                    </td>
                    <td className="px-4 py-3.5 text-xs font-semibold text-slate-700">
                      {r.request_type === 'consumable' ? 'Non-returnable' : `${r.returned_qty || 0} / ${r.quantity} returned`}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">{formatDateTime(r.return_deadline_at)}</td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
