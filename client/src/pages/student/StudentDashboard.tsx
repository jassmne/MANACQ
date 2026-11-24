import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  PackageCheck,
  Clock,
  AlertTriangle,
  ShieldCheck,
  FlaskConical,
  ArrowRight,
  CalendarClock,
} from 'lucide-react';
import { apiRequest, formatDateTime } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { StatusBadge } from '../../components/StatusBadge';

export const StudentDashboard: React.FC = () => {
  const { user } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest('/api/dashboard/student')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="p-8 text-center text-slate-500 text-sm">Loading your dashboard...</div>;
  }

  const stats = data?.stats || {};
  const reminders = data?.return_reminders || [];
  const recent = data?.recent_requests || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            Hello, {user?.full_name.split(' ')[0]}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Student ID: <span className="font-mono font-bold text-blue-800">{user?.student_id}</span> •{' '}
            {user?.program_section}
          </p>
        </div>
        <Link
          to="/student/browse"
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-sm shadow-sm shadow-blue-700/20 transition"
        >
          <FlaskConical className="w-4 h-4" />
          Browse Labs &amp; Borrow
        </Link>
      </div>

      {/* School-wide restriction alert */}
      {stats.eligibility_status !== 'Eligible' && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <div className="text-sm font-bold text-rose-900">
              School-Wide Borrowing Status: {stats.eligibility_status}
            </div>
            <p className="text-xs text-rose-800 mt-0.5">
              You currently have <strong>{stats.warning_count}</strong> active school-wide warning(s) across CHMSU
              laboratories. New borrow requests are paused until your warnings are resolved by the issuing Lab In-charge.
            </p>
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Active Borrowed</span>
            <div className="p-2 rounded-xl bg-blue-50 text-blue-700">
              <PackageCheck className="w-5 h-5" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-3">{stats.active_borrowed || 0}</div>
          <div className="text-xs text-slate-500 mt-1">
            {stats.overdue_items > 0 ? (
              <span className="text-rose-600 font-semibold">{stats.overdue_items} overdue — return now</span>
            ) : (
              'All active items on schedule'
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Pending Requests</span>
            <div className="p-2 rounded-xl bg-amber-50 text-amber-700">
              <Clock className="w-5 h-5" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-3">{stats.pending_requests || 0}</div>
          <div className="text-xs text-slate-500 mt-1">
            {stats.ready_for_pickup || 0} approved &amp; ready for pickup
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">School-Wide Warnings</span>
            <div className="p-2 rounded-xl bg-rose-50 text-rose-700">
              <AlertTriangle className="w-5 h-5" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-3">{stats.warning_count || 0}</div>
          <div className="text-xs text-slate-500 mt-1">Restriction at 3 • Ban at 5</div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Eligibility</span>
            <div className="p-2 rounded-xl bg-indigo-50 text-indigo-700">
              <ShieldCheck className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <StatusBadge status={stats.eligibility_status || 'Eligible'} className="text-sm px-3 py-1" />
          </div>
          <div className="text-xs text-slate-500 mt-2">Applies across all CHMSU labs</div>
        </div>
      </div>

      {/* Return & Pickup Reminders + Recent Activity */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-blue-700" />
              <h2 className="text-base font-bold text-slate-900">Pickup &amp; Return Reminders</h2>
            </div>
            <Link to="/student/requests" className="text-xs font-bold text-blue-700 hover:underline flex items-center gap-1">
              View All <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {reminders.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No active pickups or returns pending right now.
              </div>
            ) : (
              reminders.map((r: any) => (
                <div key={r.id} className="px-6 py-4 flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{r.item_name}</span>
                      <StatusBadge status={r.status} />
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      {r.lab_name} • Qty: {r.quantity} {r.unit} • <span className="font-mono">{r.request_code}</span>
                    </div>
                    <div className="text-xs mt-1 font-semibold text-blue-800">
                      {r.status === 'Approved'
                        ? `Pickup expires: ${formatDateTime(r.pickup_expires_at)} (Bring Student ID ${user?.student_id})`
                        : `Return deadline: ${formatDateTime(r.return_deadline_at)}`}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Recent Requests</h2>
            <Link to="/student/history" className="text-xs font-bold text-blue-700 hover:underline flex items-center gap-1">
              Borrowing History <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {recent.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">You have not submitted any requests yet.</div>
            ) : (
              recent.map((r: any) => (
                <div key={r.id} className="px-6 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 truncate">{r.item_name}</div>
                    <div className="text-xs text-slate-500">
                      {r.lab_name} • {r.quantity} {r.unit} • {formatDateTime(r.created_at)}
                    </div>
                  </div>
                  <StatusBadge status={r.status} />
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
