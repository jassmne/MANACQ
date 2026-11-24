import React, { useState } from 'react';
import { UserCircle, Lock, ShieldCheck, CheckCircle2, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { CHMSU_COLLEGES_DEPARTMENTS, CHMSU_PROGRAMS, getCollegeForProgram } from '../lib/chmsuOptions';

export const ProfilePage: React.FC = () => {
  const { user, assignedLabs, refreshUser } = useAuth();
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [programSection, setProgramSection] = useState(user?.program_section || '');
  const [department, setDepartment] = useState(user?.department || '');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const data = await apiRequest('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          full_name: fullName,
          program_section: programSection,
          department,
        }),
      });
      await refreshUser();
      setMsg({ type: 'ok', text: data.message });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Update failed.' });
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (newPassword !== confirmPassword) {
      setPwMsg({ type: 'err', text: 'New password and confirmation do not match.' });
      return;
    }
    try {
      const data = await apiRequest('/api/auth/change-password', {
        method: 'PUT',
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwMsg({ type: 'ok', text: data.message });
    } catch (err) {
      setPwMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to change password.' });
    }
  };

  if (!user) return null;

  const deptOptions = CHMSU_COLLEGES_DEPARTMENTS.includes(department) || !department
    ? CHMSU_COLLEGES_DEPARTMENTS
    : [department, ...CHMSU_COLLEGES_DEPARTMENTS];

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Account &amp; Profile Settings</h1>
        <p className="text-sm text-slate-500 mt-1">Manage your CHMSU identity details and password security.</p>
      </div>

      {/* Identity Overview Card */}
      <div className="bg-white rounded-2xl border border-sky-100 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-sky-50 border border-sky-200 text-sky-500 flex items-center justify-center">
            <UserCircle className="w-8 h-8" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold text-slate-900">{user.full_name}</h2>
              <span className="text-[11px] font-bold uppercase tracking-wide px-2.5 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">
                {user.role === 'student' ? 'Student' : 'Lab In-charge'}
              </span>
            </div>
            <p className="text-sm text-slate-500">{user.email}</p>
            <div className="flex items-center gap-3 mt-1 text-xs text-slate-600 flex-wrap">
              <span className="font-mono font-bold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-md border border-sky-200">
                {user.role === 'student' ? `Student ID: ${user.student_id}` : `Employee ID: ${user.employee_id}`}
              </span>
              <span className="inline-flex items-center gap-1 text-sky-600 font-semibold">
                <ShieldCheck className="w-3.5 h-3.5" /> Email Verified
              </span>
            </div>
          </div>
        </div>
        <div className="text-xs text-slate-500 bg-sky-50/50 px-4 py-2.5 rounded-xl border border-sky-100">
          <div>Session Timeout: <strong className="text-slate-700">30 minutes idle</strong></div>
          {user.role === 'instructor' && (
            <div className="mt-1">Assigned Labs: <strong className="text-slate-700">{assignedLabs.length}</strong></div>
          )}
          {user.role === 'student' && (
            <div className="mt-1">
              College: <strong className="text-sky-700">{user.department || getCollegeForProgram(user.program_section)}</strong>
            </div>
          )}
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        {/* Edit Profile */}
        <form onSubmit={handleSaveProfile} className="bg-white rounded-2xl border border-sky-100 p-6 space-y-4">
          <h3 className="text-base font-bold text-slate-900">Profile Details</h3>
          {msg && (
            <div
              className={`p-3 rounded-xl text-xs font-medium flex items-center gap-2 ${msg.type === 'ok'
                ? 'bg-sky-50 text-sky-800 border border-sky-200'
                : 'bg-rose-50 text-rose-800 border border-rose-200'
                }`}
            >
              {msg.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              {msg.text}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Full Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm focus:border-sky-400 outline-none"
            />
          </div>

          {user.role === 'student' ? (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Program &amp; Section</label>
              <input
                type="text"
                required
                list="chmsu-program-list"
                value={programSection}
                onChange={(e) => setProgramSection(e.target.value)}
                placeholder="e.g., BSIT 3-A"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm focus:border-sky-400 outline-none"
              />
              <datalist id="chmsu-program-list">
                {CHMSU_PROGRAMS.map((p) => (
                  <option key={p.code} value={`${p.code} 1-A`} />
                ))}
              </datalist>
              {programSection && (
                <p className="text-[11px] text-sky-700 mt-1.5">
                  Mapped College Labs: <strong>{getCollegeForProgram(programSection)}</strong>
                </p>
              )}
            </div>
          ) : (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">College / Department</label>
              <select
                required
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm focus:border-sky-400 outline-none"
              >
                <option value="">Select College / Department...</option>
                {deptOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="submit"
            className="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-sm font-bold transition"
          >
            Save Profile Changes
          </button>
        </form>

        {/* Change Password */}
        <form onSubmit={handleChangePassword} className="bg-white rounded-2xl border border-sky-100 p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-sky-500" />
            <h3 className="text-base font-bold text-slate-900">Change Password</h3>
          </div>
          {pwMsg && (
            <div
              className={`p-3 rounded-xl text-xs font-medium flex items-center gap-2 ${pwMsg.type === 'ok'
                ? 'bg-sky-50 text-sky-800 border border-sky-200'
                : 'bg-rose-50 text-rose-800 border border-rose-200'
                }`}
            >
              {pwMsg.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              {pwMsg.text}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Current Password</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm focus:border-sky-400 outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">New Password (min 8 chars)</label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm focus:border-sky-400 outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Confirm New Password</label>
            <input
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm focus:border-sky-400 outline-none"
            />
          </div>

          <button
            type="submit"
            className="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-sm font-bold transition"
          >
            Update Password
          </button>
        </form>
      </div>
    </div>
  );
};
