import React, { useEffect, useState } from 'react';
import { AlertTriangle, ShieldCheck, Info } from 'lucide-react';
import { apiRequest, formatDateTime } from '../../lib/api';
import { SchoolWidePolicy, WarningRecord } from '../../types';
import { StatusBadge } from '../../components/StatusBadge';

export const StudentWarnings: React.FC = () => {
  const [data, setData] = useState<{
    warning_count: number;
    eligibility_status: string;
    restricted_until: string | null;
    policy: SchoolWidePolicy;
    warnings: WarningRecord[];
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest('/api/warnings/my')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) {
    return <div className="p-8 text-center text-sm text-slate-500">Loading your school-wide warning record...</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">My Warnings &amp; School-Wide Eligibility</h1>
        <p className="text-sm text-slate-500 mt-1">
          Warnings are counted school-wide across all CHMSU laboratories to uphold shared equipment accountability.
        </p>
      </div>

      {/* Status Summary Cards */}
      <div className="grid md:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Active School-Wide Warnings</div>
          <div className="text-4xl font-extrabold text-slate-900 mt-2">{data.warning_count}</div>
          <div className="text-xs text-slate-500 mt-1">
            Total warnings on record: {data.warnings.length}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Borrowing Eligibility</div>
          <div className="mt-3">
            <StatusBadge status={data.eligibility_status} className="text-sm px-3.5 py-1" />
          </div>
          {data.restricted_until && data.eligibility_status === 'Temporarily Restricted' && (
            <div className="text-xs text-amber-800 font-semibold mt-2">
              Restricted until: {formatDateTime(data.restricted_until)}
            </div>
          )}
        </div>

        <div className="bg-blue-50/70 rounded-2xl border border-blue-200 p-5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-900">
            <ShieldCheck className="w-4 h-4 text-blue-700" /> School-Wide Thresholds
          </div>
          <ul className="text-xs text-blue-950 space-y-1.5 mt-2.5">
            <li>• <strong>0–2 active warnings:</strong> Eligible across all labs</li>
            <li>• <strong>{data.policy.restriction_threshold} active warnings:</strong> Temporarily Restricted ({data.policy.restriction_days} days)</li>
            <li>• <strong>{data.policy.ban_threshold}+ active warnings:</strong> School-Wide Ban pending clearance</li>
          </ul>
        </div>
      </div>

      {/* Policy Explanation */}
      <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 text-xs text-indigo-950 flex items-start gap-3">
        <Info className="w-5 h-5 text-indigo-700 shrink-0 mt-0.5" />
        <div>
          <div className="font-bold">School-Wide Accountability Policy</div>
          <p className="mt-1 leading-relaxed">
            {data.policy.description} To have a warning cleared or adjusted, coordinate directly with the Lab In-charge
            of the laboratory that issued the warning.
          </p>
        </div>
      </div>

      {/* Warnings List */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600" />
          <h2 className="text-base font-bold text-slate-900">Warning History Across All Laboratories</h2>
        </div>

        {data.warnings.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Great standing! You have zero laboratory warnings on record.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.warnings.map((w) => (
              <div key={w.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <StatusBadge status={w.status} />
                    <span className="text-xs font-bold text-blue-800 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200">
                      {w.lab_name} ({w.lab_code})
                    </span>
                    <span className="text-xs font-semibold text-slate-600">{w.warning_type}</span>
                    {w.request_code && (
                      <span className="font-mono text-xs text-slate-500">Ref: {w.request_code}</span>
                    )}
                  </div>
                  <p className="text-sm text-slate-800 font-medium">{w.reason}</p>
                  <div className="text-xs text-slate-500">
                    Issued {formatDateTime(w.created_at)} by {w.issued_by_name || 'Automated Overdue Monitor'}
                  </div>
                  {w.cleared_at && (
                    <div className="text-xs text-indigo-700 font-medium">
                      {w.status} by {w.cleared_by_name} on {formatDateTime(w.cleared_at)} — {w.clear_reason}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
