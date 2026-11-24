import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ClipboardList,
  PackageCheck,
  AlertTriangle,
  FlaskConical,
  CalendarDays,
  Clock,
  Wrench,
  ArrowRight,
  PackageMinus,
} from 'lucide-react';
import { apiRequest, formatDateTime, formatDate } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { StatusBadge } from '../../components/StatusBadge';

export const InstructorDashboard: React.FC = () => {
  const { user, assignedLabs } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest('/api/dashboard/instructor')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="p-8 text-center text-sm text-slate-500">Loading laboratory dashboard...</div>;
  }

  const stats = data?.stats || {};

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Instructor Dashboard</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {user?.full_name} ({user?.employee_id}) • <strong className="text-sky-700">{user?.department}</strong> •{' '}
            Showing data strictly for your{' '}
            <strong className="text-sky-700">{assignedLabs.length} assigned laboratory(ies)</strong>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/instructor/requests"
            className="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-sm font-bold shadow-xs transition"
          >
            Process Requests
          </Link>
          <Link
            to="/instructor/schedules"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-sky-200 hover:bg-sky-50 text-sky-700 text-sm font-bold transition"
          >
            <CalendarDays className="w-4 h-4" /> Class Schedules
          </Link>
        </div>
      </div>

      {data?.has_labs && stats.my_schedules_count === 0 && (
        <div className="p-4 rounded-2xl bg-sky-50 border border-sky-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 text-xs sm:text-sm text-slate-700">
            <CalendarDays className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-slate-900">Set up your teaching schedules</div>
              <p className="text-xs text-slate-600 mt-0.5">
                Add the subjects, sections, days, and class times you teach so your students can see their scheduled
                time to borrow laboratory items.
              </p>
            </div>
          </div>
          <Link
            to="/instructor/schedules"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-bold whitespace-nowrap self-start sm:self-auto"
          >
            Add Schedules <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}

      {!data?.has_labs && (
        <div className="p-6 rounded-2xl bg-sky-50 border border-sky-200 text-center space-y-3">
          <FlaskConical className="w-10 h-10 text-sky-600 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900">No laboratories registered yet for {user?.department}</h2>
          <p className="text-sm text-slate-600 max-w-lg mx-auto">
            Your department does not have a laboratory configured yet. Please contact the system administrator or check
            your Class Schedules page.
          </p>
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Link to="/instructor/requests" className="bg-white rounded-2xl border border-slate-200 p-5 hover:border-blue-300 transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-slate-500">Pending Queue</span>
            <div className="p-2 rounded-xl bg-amber-50 text-amber-700">
              <ClipboardList className="w-5 h-5" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-3">{stats.pending_requests || 0}</div>
          <div className="text-xs text-slate-500 mt-1">{stats.approved_awaiting_pickup || 0} approved awaiting pickup</div>
        </Link>

        <Link to="/instructor/returns" className="bg-white rounded-2xl border border-slate-200 p-5 hover:border-sky-300 transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-slate-500">Approved &amp; Awaiting Return</span>
            <div className="p-2 rounded-xl bg-sky-50 text-sky-600">
              <PackageCheck className="w-5 h-5" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-3">
            {(stats.approved_awaiting_pickup || 0) + (stats.released_awaiting_return || 0) + (stats.overdue_items || 0)}
          </div>
          <div className="text-xs text-rose-600 font-semibold mt-1">{stats.overdue_items || 0} overdue equipment</div>
        </Link>

        <Link to="/instructor/inventory" className="bg-white rounded-2xl border border-slate-200 p-5 hover:border-blue-300 transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-slate-500">Low / Out Stock</span>
            <div className="p-2 rounded-xl bg-rose-50 text-rose-700">
              <PackageMinus className="w-5 h-5" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-3">{stats.low_stock_items || 0}</div>
          <div className="text-xs text-amber-700 font-semibold mt-1">{stats.expiring_items || 0} expiring within 30d</div>
        </Link>

        <Link to="/instructor/returns" className="bg-white rounded-2xl border border-slate-200 p-5 hover:border-blue-300 transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-slate-500">Under Repair</span>
            <div className="p-2 rounded-xl bg-violet-50 text-violet-700">
              <Wrench className="w-5 h-5" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-3">{stats.active_repairs || 0}</div>
          <div className="text-xs text-slate-500 mt-1">Items marked Unavailable</div>
        </Link>
      </div>

      {/* Operational Lists */}
      <div className="grid lg:grid-cols-2 gap-6">
        {/* Pending FCFS Queue */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Next in Request Queue (FCFS)</h2>
            <Link to="/instructor/requests" className="text-xs font-bold text-blue-700 hover:underline">
              Open Queue →
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.pending_queue || []).length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No pending requests right now.</div>
            ) : (
              data.pending_queue.map((r: any) => (
                <div key={r.id} className="px-6 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {r.item_name} × {r.quantity} {r.unit}
                    </div>
                    <div className="text-xs text-slate-500">
                      {r.student_name} (<span className="font-mono">{r.student_code}</span>) • {r.lab_name}
                    </div>
                  </div>
                  <StatusBadge status={r.request_type} />
                </div>
              ))
            )}
          </div>
        </div>

        {/* Overdue Equipment */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600" /> Overdue Equipment
            </h2>
            <Link to="/instructor/returns" className="text-xs font-bold text-blue-700 hover:underline">
              Process Returns →
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.overdue_list || []).length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No overdue items in your assigned labs.</div>
            ) : (
              data.overdue_list.map((r: any) => (
                <div key={r.id} className="px-6 py-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{r.item_name}</div>
                    <div className="text-xs text-slate-500">
                      {r.student_name} (<span className="font-mono">{r.student_code}</span>) • Due{' '}
                      {formatDateTime(r.return_deadline_at)}
                    </div>
                  </div>
                  <StatusBadge status="Overdue" />
                </div>
              ))
            )}
          </div>
        </div>

        {/* Low Stock Alerts */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Low Stock / Reorder Alerts</h2>
            <Link to="/instructor/inventory" className="text-xs font-bold text-blue-700 hover:underline">
              Manage Stock →
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.low_stock_list || []).length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">All items are above reorder levels.</div>
            ) : (
              data.low_stock_list.map((i: any) => (
                <div key={i.id} className="px-6 py-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{i.name}</div>
                    <div className="text-xs text-slate-500">
                      {i.lab_name} • Reorder level: {i.reorder_level} {i.unit}
                    </div>
                  </div>
                  <span className="text-xs font-bold text-rose-700 bg-rose-50 px-2.5 py-1 rounded-full border border-rose-200">
                    {i.available_qty} {i.unit} left
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Expiring Consumables */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600" /> Expiring Consumables (30 Days)
            </h2>
            <Link to="/instructor/reports" className="text-xs font-bold text-blue-700 hover:underline">
              Expiry Report →
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.expiring_list || []).length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No consumables expiring within 30 days.</div>
            ) : (
              data.expiring_list.map((i: any) => (
                <div key={i.id} className="px-6 py-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{i.name}</div>
                    <div className="text-xs text-slate-500">
                      {i.lab_name} • Lot: {i.lot_number || 'N/A'} • {i.available_qty} {i.unit}
                    </div>
                  </div>
                  <span className="text-xs font-bold text-amber-800 bg-amber-50 px-2.5 py-1 rounded-full border border-amber-200">
                    Exp: {formatDate(i.expiry_date)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
