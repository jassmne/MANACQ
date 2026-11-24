import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  PackageCheck,
  Clock,
  FlaskConical,
  ArrowRight,
  CalendarClock,
  Building2,
  CheckCircle2,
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
  const mySchedules = data?.my_schedules || [];
  const allowedLabs = data?.allowed_labs || [];
  const studentCollege = stats.student_college || user?.department || '';

  const formatHHMM = (hhmm?: string) => {
    if (!hhmm) return '';
    const [hStr, mStr] = hhmm.split(':');
    const h = Number(hStr);
    return `${h % 12 || 12}:${mStr || '00'} ${h >= 12 ? 'PM' : 'AM'}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            Hello, {user?.full_name.split(' ')[0]}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Student ID: <span className="font-mono font-bold text-sky-600">{user?.student_id}</span> •{' '}
            {user?.program_section}
            {studentCollege ? ` • ${studentCollege}` : ''}
          </p>
        </div>
        <Link
          to="/student/browse"
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-bold text-sm shadow-xs transition"
        >
          <FlaskConical className="w-4 h-4" />
          Browse Labs &amp; Borrow
        </Link>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-sky-100 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Active Borrowed</span>
            <div className="p-2 rounded-xl bg-sky-50 text-sky-600">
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

        <div className="bg-white rounded-2xl border border-sky-100 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Pending Requests</span>
            <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
              <Clock className="w-5 h-5" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-3">{stats.pending_requests || 0}</div>
          <div className="text-xs text-slate-500 mt-1">Awaiting Lab In-charge approval</div>
        </div>

        <div className="bg-white rounded-2xl border border-sky-100 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Ready for Pickup</span>
            <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-3">{stats.ready_for_pickup || 0}</div>
          <div className="text-xs text-slate-500 mt-1">Bring your CHMSU Student ID</div>
        </div>

        <div className="bg-white rounded-2xl border border-sky-100 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">My College Labs</span>
            <div className="p-2 rounded-xl bg-sky-50 text-sky-600">
              <Building2 className="w-5 h-5" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-3">{stats.allowed_labs_count ?? allowedLabs.length}</div>
          <div className="text-xs text-sky-700 font-medium mt-1 truncate" title={studentCollege}>
            {studentCollege || 'College laboratories'}
          </div>
        </div>
      </div>

      {/* My Scheduled Borrowing Times (Strictly for student's section!) */}
      <div className="bg-white rounded-2xl border border-sky-100 p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-sky-600">
              My Scheduled Borrowing Times • {user?.program_section}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Equipment can only be borrowed during the class schedules posted by your instructors.
            </p>
          </div>
          <Link
            to="/student/browse"
            className="text-xs font-bold text-sky-600 hover:underline whitespace-nowrap flex items-center gap-1"
          >
            Borrow for Class <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {mySchedules.length === 0 ? (
          <div className="p-4 rounded-xl bg-sky-50/50 border border-sky-100 text-xs text-slate-600">
            No class schedules have been posted yet for <strong>{user?.program_section}</strong>. Check back once your
            instructor adds your schedule.
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {mySchedules.map((s: any) => (
              <div key={s.id} className="p-3.5 rounded-xl bg-sky-50/60 border border-sky-100 space-y-1">
                <div className="text-sm font-extrabold text-slate-900">{s.subject}</div>
                <div className="text-xs font-semibold text-sky-700">{s.lab_name}</div>
                <div className="text-xs text-slate-600">
                  <strong>{s.day_of_week}</strong> • {formatHHMM(s.start_time)} – {formatHHMM(s.end_time)}
                </div>
                {s.instructor_name && (
                  <div className="text-[11px] text-slate-500">Instructor: {s.instructor_name}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Return & Pickup Reminders + Recent Activity */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-sky-100 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-sky-600" />
              <h2 className="text-base font-bold text-slate-900">Pickup &amp; Return Reminders</h2>
            </div>
            <Link to="/student/requests" className="text-xs font-bold text-sky-600 hover:underline flex items-center gap-1">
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
                    <div className="text-xs mt-1 font-semibold text-sky-700">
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

        <div className="bg-white rounded-2xl border border-sky-100 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Recent Requests</h2>
            <Link to="/student/history" className="text-xs font-bold text-sky-600 hover:underline flex items-center gap-1">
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
