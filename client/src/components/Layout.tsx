import React, { useState, useEffect, useCallback } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  FlaskConical,
  CalendarDays,
  Package,
  ClipboardList,
  History,
  Wrench,
  FileBarChart2,
  ShieldCheck,
  Bell,
  LogOut,
  UserCircle,
  Menu,
  X,
  CheckCheck,
  Clock,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, formatDateTime } from '../lib/api';
import { NotificationItem } from '../types';

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, assignedLabs, logout, sessionWarning } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const loadNotifications = useCallback(async () => {
    try {
      const data = await apiRequest('/api/notifications');
      setNotifications(data.notifications || []);
      setUnreadCount(data.unread_count || 0);
    } catch {
      // ignore transient errors
    }
  }, []);

  useEffect(() => {
    loadNotifications();
    const timer = window.setInterval(loadNotifications, 25000);
    return () => window.clearInterval(timer);
  }, [loadNotifications]);

  const handleMarkRead = async (n: NotificationItem) => {
    if (!n.is_read) {
      await apiRequest(`/api/notifications/${n.id}/read`, { method: 'PATCH' }).catch(() => { });
      loadNotifications();
    }
    setNotifOpen(false);
    if (n.link) navigate(n.link);
  };

  const handleMarkAllRead = async () => {
    await apiRequest('/api/notifications/read-all', { method: 'POST' }).catch(() => { });
    loadNotifications();
  };

  const studentNav = [
    { to: '/student/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/student/browse', label: 'Browse Labs & Items', icon: FlaskConical },
    { to: '/student/requests', label: 'My Requests', icon: ClipboardList },
    { to: '/student/history', label: 'Borrowing History', icon: History },
    { to: '/profile', label: 'My Profile', icon: UserCircle },
  ];

  const instructorNav = [
    { to: '/instructor/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/instructor/schedules', label: 'Class Schedules', icon: CalendarDays },
    { to: '/instructor/inventory', label: 'Inventory', icon: Package },
    { to: '/instructor/requests', label: 'Request Queue', icon: ClipboardList },
    { to: '/instructor/returns', label: 'Returns & Breakage', icon: Wrench },
    { to: '/instructor/reports', label: 'Lab Reports', icon: FileBarChart2 },
    { to: '/instructor/audit', label: 'Audit Trail', icon: ShieldCheck },
    { to: '/profile', label: 'My Profile', icon: UserCircle },
  ];

  const navItems = user?.role === 'instructor' ? instructorNav : studentNav;

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-sky-100">
      <div className="px-5 py-5 border-b border-sky-100">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-sky-50 border border-sky-200 text-sky-500 flex items-center justify-center">
            <FlaskConical className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-extrabold tracking-tight text-slate-900 truncate">CHMSU LabSys</div>
            <div className="text-[11px] font-medium text-slate-500 truncate">Laboratory Inventory &amp; Borrowing</div>
          </div>
        </div>
      </div>

      <div className="px-4 py-3 border-b border-sky-100 bg-sky-50/50">
        <div className="text-xs font-bold text-slate-900 truncate">{user?.full_name}</div>
        <div className="flex items-center justify-between mt-1 gap-2">
          <span className="text-[11px] font-mono font-semibold text-sky-600 bg-white px-2 py-0.5 rounded-md border border-sky-200">
            {user?.role === 'student' ? user.student_id : user?.employee_id}
          </span>
          <span className="text-[11px] font-semibold uppercase tracking-wide text-sky-600">
            {user?.role === 'student' ? 'Student' : 'Lab In-charge'}
          </span>
        </div>
        {user?.role === 'instructor' ? (
          <div className="mt-1.5 space-y-0.5">
            {user.department && (
              <div className="text-[11px] font-medium text-sky-700 truncate" title={user.department}>
                {user.department}
              </div>
            )}
            <div className="text-[11px] text-slate-500">
              Department Labs: <span className="font-semibold text-slate-700">{assignedLabs.length}</span>
            </div>
          </div>
        ) : (
          user?.department && (
            <div className="text-[11px] text-slate-500 mt-1.5 truncate" title={user.department}>
              {user.department}
            </div>
          )
        )}
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = location.pathname === item.to;
          return (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all ${active
                  ? 'bg-sky-100/90 text-sky-700 border border-sky-200/80 shadow-2xs'
                  : 'text-slate-600 hover:bg-sky-50/70 hover:text-sky-700'
                }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-sky-600' : 'text-slate-400'}`} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="p-3 border-t border-sky-100">
        <button
          onClick={() => logout()}
          className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-rose-600 bg-rose-50/70 hover:bg-rose-100 transition"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#f5f9ff]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 max-w-[85vw] h-full shadow-2xl">{sidebarContent}</div>
          <div className="flex-1 bg-slate-900/30" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Topbar */}
        <header className="sticky top-0 z-30 bg-white/90 backdrop-blur border-b border-sky-100 px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-sky-50"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-sky-500">
                Carlos Hilado Memorial State University
              </div>
              <div className="text-sm font-bold text-slate-900 truncate">
                Laboratory Inventory &amp; Borrowing System
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {sessionWarning && (
              <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                <Clock className="w-3.5 h-3.5" />
                Session expiring soon — interact to stay signed in
              </div>
            )}

            {/* Notifications Dropdown */}
            <div className="relative">
              <button
                onClick={() => setNotifOpen((o) => !o)}
                className="relative p-2.5 rounded-xl bg-sky-50/70 hover:bg-sky-100 text-slate-600 hover:text-sky-700 border border-sky-100 transition"
                aria-label="Notifications"
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setNotifOpen(false)} />
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl shadow-xl border border-sky-100 z-50 overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-sky-50/50">
                      <span className="text-sm font-bold text-slate-900">Notifications ({unreadCount} unread)</span>
                      <div className="flex items-center gap-2">
                        {unreadCount > 0 && (
                          <button
                            onClick={handleMarkAllRead}
                            className="text-xs font-semibold text-sky-600 hover:underline flex items-center gap-1"
                          >
                            <CheckCheck className="w-3.5 h-3.5" /> Mark all read
                          </button>
                        )}
                        <button onClick={() => setNotifOpen(false)} className="text-slate-400 hover:text-slate-600">
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
                      {notifications.length === 0 ? (
                        <div className="p-6 text-center text-sm text-slate-500">No notifications yet.</div>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            onClick={() => handleMarkRead(n)}
                            className={`w-full text-left px-4 py-3 hover:bg-sky-50/50 transition ${n.is_read ? 'bg-white' : 'bg-sky-50/40'
                              }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900">{n.title}</span>
                              {!n.is_read && <span className="w-2 h-2 rounded-full bg-sky-500 mt-1 shrink-0" />}
                            </div>
                            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{n.message}</p>
                            <div className="text-[10px] text-slate-400 mt-1">{formatDateTime(n.created_at)}</div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
};
