import React, { useEffect, useState } from 'react';
import { ShieldCheck, Search } from 'lucide-react';
import { apiRequest, formatDateTime } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';

export const AuditTrailPage: React.FC = () => {
  const { assignedLabs } = useAuth();
  const [logs, setLogs] = useState<any[]>([]);
  const [labId, setLabId] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const loadLogs = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (labId) qs.set('lab_id', labId);
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiRequest(`/api/audit?${qs.toString()}`);
      setLogs(res.logs || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, [labId]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Laboratory Audit Trail</h1>
        <p className="text-sm text-slate-500 mt-1">
          Complete immutable record of who performed what action and when across your assigned laboratories.
        </p>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadLogs()}
            placeholder="Search user, action, reference code, or details..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-600"
          />
        </div>
        <select
          value={labId}
          onChange={(e) => setLabId(e.target.value)}
          className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white"
        >
          <option value="">All Assigned Labs</option>
          {assignedLabs.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <button onClick={loadLogs} className="px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold">
          Search
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading audit logs...</div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">No audit entries found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  <th className="text-left px-5 py-3.5 font-bold">Timestamp</th>
                  <th className="text-left px-4 py-3.5 font-bold">Actor</th>
                  <th className="text-left px-4 py-3.5 font-bold">Laboratory</th>
                  <th className="text-left px-4 py-3.5 font-bold">Action</th>
                  <th className="text-left px-5 py-3.5 font-bold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3 text-slate-500 whitespace-nowrap">{formatDateTime(l.created_at)}</td>
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">{l.user_name}</div>
                      <div className="text-[11px] uppercase text-blue-700 font-semibold">{l.user_role}</div>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-700">{l.lab_name || 'System'}</td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200 font-mono font-bold">
                        <ShieldCheck className="w-3 h-3" /> {l.action}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-slate-600">{l.details}</td>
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
