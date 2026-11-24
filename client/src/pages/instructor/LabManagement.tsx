import React, { useEffect, useState } from 'react';
import {
  Plus,
  Settings,
  Users,
  Edit3,
  Trash2,
  Building2,
  CalendarDays,
  Clock,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { LabMember, LabSession, Laboratory } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { Modal } from '../../components/Modal';
import { CHMSU_SECTION_GROUPS } from '../../lib/chmsuOptions';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function formatHHMM(hhmm?: string) {
  if (!hhmm) return '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  return `${h % 12 || 12}:${mStr || '00'} ${h >= 12 ? 'PM' : 'AM'}`;
}

export const LabManagement: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const [labs, setLabs] = useState<Laboratory[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create/Edit Lab Modal
  const [labModalOpen, setLabModalOpen] = useState(false);
  const [editingLab, setEditingLab] = useState<Laboratory | null>(null);
  const [form, setForm] = useState({
    name: '',
    code: '',
    building: '',
    room: '',
    lab_type: '',
    department: user?.department || 'College of Arts and Sciences (CAS)',
    description: '',
    operating_open: '07:00',
    operating_close: '21:00',
  });

  // Operating Hours & Schedule Settings Modal
  const [settingsLab, setSettingsLab] = useState<Laboratory | null>(null);
  const [settingsForm, setSettingsForm] = useState({
    operating_open: '07:00',
    operating_close: '21:00',
    return_buffer_minutes: 15,
    pickup_window_before_minutes: 15,
    pickup_grace_minutes: 10,
    max_qty_per_request: 10,
  });

  // Lab Schedule / Sessions Modal
  const [sessionsLab, setSessionsLab] = useState<Laboratory | null>(null);
  const [sessions, setSessions] = useState<LabSession[]>([]);
  const [sesForm, setSesForm] = useState({
    subject: '',
    section: '',
    day_of_week: 'Monday',
    start_time: '18:00',
    end_time: '21:00',
  });

  // Department Instructors Modal
  const [membersLab, setMembersLab] = useState<Laboratory | null>(null);
  const [members, setMembers] = useState<LabMember[]>([]);

  // Remove Laboratory Modal
  const [deleteTarget, setDeleteTarget] = useState<Laboratory | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadLabs = async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/labs');
      setLabs(res.labs || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLabs();
  }, []);

  const flash = (type: 'ok' | 'err', text: string) => setNotice({ type, text });

  const openCreateLab = () => {
    setEditingLab(null);
    setForm({
      name: '',
      code: '',
      building: '',
      room: '',
      lab_type: '',
      department: user?.department || 'College of Arts and Sciences (CAS)',
      description: '',
      operating_open: '07:00',
      operating_close: '21:00',
    });
    setLabModalOpen(true);
  };

  const openEditLab = (lab: Laboratory) => {
    setEditingLab(lab);
    setForm({
      name: lab.name,
      code: lab.code,
      building: lab.building,
      room: lab.room,
      lab_type: lab.lab_type,
      department: lab.department || user?.department || 'College of Arts and Sciences (CAS)',
      description: lab.description || '',
      operating_open: lab.operating_open,
      operating_close: lab.operating_close,
    });
    setLabModalOpen(true);
  };

  const handleSaveLab = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = editingLab
        ? await apiRequest(`/api/labs/${editingLab.id}`, { method: 'PUT', body: JSON.stringify(form) })
        : await apiRequest('/api/labs', { method: 'POST', body: JSON.stringify(form) });
      flash('ok', res.message);
      setLabModalOpen(false);
      await loadLabs();
      await refreshUser();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to save laboratory.');
    }
  };

  const openSettings = (lab: Laboratory) => {
    setSettingsLab(lab);
    setSettingsForm({
      operating_open: lab.operating_open || '07:00',
      operating_close: lab.operating_close || '21:00',
      return_buffer_minutes: lab.return_buffer_minutes ?? 15,
      pickup_window_before_minutes: lab.pickup_window_before_minutes ?? 15,
      pickup_grace_minutes: lab.pickup_grace_minutes ?? 10,
      max_qty_per_request: lab.max_qty_per_request ?? 10,
    });
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsLab) return;
    try {
      const res = await apiRequest(`/api/labs/${settingsLab.id}/settings`, {
        method: 'PUT',
        body: JSON.stringify(settingsForm),
      });
      flash('ok', res.message);
      setSettingsLab(null);
      loadLabs();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to save settings.');
    }
  };

  const openSessions = async (lab: Laboratory) => {
    setSessionsLab(lab);
    const res = await apiRequest(`/api/labs/${lab.id}/sessions`);
    setSessions(res.sessions || []);
  };

  const handleAddSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionsLab) return;
    try {
      const res = await apiRequest(`/api/labs/${sessionsLab.id}/sessions`, {
        method: 'POST',
        body: JSON.stringify(sesForm),
      });
      flash('ok', res.message);
      setSesForm({ ...sesForm, subject: '', section: '' });
      await openSessions(sessionsLab);
      loadLabs();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not add session.');
    }
  };

  const handleDeleteSession = async (sessionId: number) => {
    if (!sessionsLab) return;
    await apiRequest(`/api/labs/${sessionsLab.id}/sessions/${sessionId}`, { method: 'DELETE' });
    await openSessions(sessionsLab);
    loadLabs();
  };

  const openMembers = async (lab: Laboratory) => {
    setMembersLab(lab);
    const res = await apiRequest(`/api/labs/${lab.id}/members`);
    setMembers(res.members || []);
  };

  const handleDeleteLab = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await apiRequest(`/api/labs/${deleteTarget.id}`, { method: 'DELETE' });
      flash('ok', res.message);
      setDeleteTarget(null);
      await loadLabs();
      await refreshUser();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not remove laboratory.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Laboratory Management &amp; Schedules</h1>
          <p className="text-sm text-slate-500 mt-1">
            You have immediate access to all laboratories under{' '}
            <strong className="text-sky-700">{user?.department}</strong>. Configure Operating Hours, manage class
            Sessions, and update lab details.
          </p>
        </div>
        <button
          onClick={openCreateLab}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-sm font-bold shadow-xs transition"
        >
          <Plus className="w-4 h-4" /> Create New Laboratory
        </button>
      </div>

      {notice && (
        <div
          className={`p-3.5 rounded-xl text-xs font-semibold flex items-center gap-2 ${notice.type === 'ok'
            ? 'bg-sky-50 text-sky-900 border border-sky-200'
            : 'bg-rose-50 text-rose-800 border border-rose-200'
            }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          {notice.text}
        </div>
      )}

      {/* Department Laboratories */}
      <div>
        <h2 className="text-base font-bold text-slate-900 mb-3">
          {user?.department || 'Department'} Laboratories ({labs.length})
        </h2>
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading laboratories...</div>
        ) : labs.length === 0 ? (
          <div className="bg-white rounded-2xl border border-sky-100 p-8 text-center text-sm text-slate-500">
            No laboratories are registered under <strong>{user?.department}</strong> yet. Click{' '}
            <strong>Create New Laboratory</strong> above to add one.
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-4">
            {labs.map((lab) => (
              <div key={lab.id} className="bg-white rounded-2xl border border-sky-100 p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs font-bold text-sky-600">{lab.code}</span>
                      <h3 className="text-lg font-extrabold text-slate-900 mt-0.5">{lab.name}</h3>
                    </div>
                    {lab.department && (
                      <span className="text-[11px] font-semibold text-sky-700 bg-sky-50 border border-sky-200 px-2.5 py-0.5 rounded-full">
                        {lab.department}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5" /> {lab.building} • Room {lab.room} • {lab.lab_type}
                  </div>
                  <p className="text-xs text-slate-600 mt-2">{lab.description}</p>

                  <div className="mt-4 p-3 rounded-xl bg-sky-50/60 border border-sky-100 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-slate-500">Operating Hours:</span>{' '}
                      <strong className="text-slate-800">
                        {formatHHMM(lab.operating_open)} – {formatHHMM(lab.operating_close)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Return Buffer:</span>{' '}
                      <strong className="text-slate-800">+{lab.return_buffer_minutes} mins</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Pickup Grace:</span>{' '}
                      <strong className="text-slate-800">{lab.pickup_grace_minutes} mins</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Scheduled Sessions:</span>{' '}
                      <strong className="text-sky-700">{lab.sessions?.length || 0} active</strong>
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => openSessions(lab)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-xs font-bold text-white"
                  >
                    <CalendarDays className="w-3.5 h-3.5" /> Sessions ({lab.sessions?.length || 0})
                  </button>
                  <button
                    onClick={() => openSettings(lab)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700"
                  >
                    <Settings className="w-3.5 h-3.5" /> Operating Hours
                  </button>
                  <button
                    onClick={() => openEditLab(lab)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                  <button
                    onClick={() => openMembers(lab)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-xs font-bold text-sky-700 border border-sky-200"
                  >
                    <Users className="w-3.5 h-3.5" /> Instructors ({lab.in_charges.length})
                  </button>
                  <button
                    onClick={() => setDeleteTarget(lab)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-xs font-bold text-rose-700 border border-rose-200 ml-auto"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Lab Schedule / Sessions Modal */}
      <Modal
        open={Boolean(sessionsLab)}
        onClose={() => setSessionsLab(null)}
        title={`Lab Schedule & Sessions — ${sessionsLab?.name || ''}`}
        subtitle={
          sessionsLab
            ? `Operating Hours: ${formatHHMM(sessionsLab.operating_open)} – ${formatHHMM(sessionsLab.operating_close)} • Return Buffer: +${sessionsLab.return_buffer_minutes} mins`
            : ''
        }
        maxWidth="max-w-2xl"
      >
        <div className="space-y-5">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
            Session end time plus the return buffer ({sessionsLab?.return_buffer_minutes ?? 15} mins) must not exceed the
            laboratory&apos;s closing time. Pickup windows never open earlier than the laboratory&apos;s opening time.
          </div>
          <form onSubmit={handleAddSession} className="p-4 rounded-2xl bg-sky-50/70 border border-sky-100 space-y-3">
            <div className="text-xs font-bold text-sky-900">Add Class Session</div>
            <div className="grid sm:grid-cols-2 gap-2.5">
              <input
                required
                value={sesForm.subject}
                onChange={(e) => setSesForm({ ...sesForm, subject: e.target.value })}
                placeholder="Subject (e.g., IT 301)"
                className="px-3 py-2 rounded-xl border border-sky-200 bg-white text-xs"
              />
              <select
                required
                value={sesForm.section}
                onChange={(e) => setSesForm({ ...sesForm, section: e.target.value })}
                className="px-3 py-2 rounded-xl border border-sky-200 bg-white text-xs"
              >
                <option value="">Select Section (e.g., BSIS 2-A)...</option>
                {CHMSU_SECTION_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.options.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <select
                value={sesForm.day_of_week}
                onChange={(e) => setSesForm({ ...sesForm, day_of_week: e.target.value })}
                className="px-3 py-2 rounded-xl border border-sky-200 bg-white text-xs"
              >
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <input
                type="time"
                required
                value={sesForm.start_time}
                onChange={(e) => setSesForm({ ...sesForm, start_time: e.target.value })}
                className="px-3 py-2 rounded-xl border border-sky-200 bg-white text-xs"
              />
              <input
                type="time"
                required
                value={sesForm.end_time}
                onChange={(e) => setSesForm({ ...sesForm, end_time: e.target.value })}
                className="px-3 py-2 rounded-xl border border-sky-200 bg-white text-xs"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-bold"
            >
              + Add Session to Schedule
            </button>
          </form>

          <div className="space-y-2">
            <div className="text-xs font-bold uppercase text-slate-500">Active Sessions ({sessions.length})</div>
            {sessions.length === 0 ? (
              <p className="text-xs text-slate-400">No sessions scheduled yet.</p>
            ) : (
              sessions.map((s) => (
                <div
                  key={s.id}
                  className="p-3.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      {s.subject} <span className="text-sky-600">({s.section})</span>
                    </div>
                    <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                      <Clock className="w-3.5 h-3.5 text-sky-500" />
                      {s.day_of_week} • {formatHHMM(s.start_time)} – {formatHHMM(s.end_time)}
                    </div>
                  </div>
                  <button
                    onClick={() => handleDeleteSession(s.id)}
                    className="p-2 rounded-lg text-rose-600 hover:bg-rose-50"
                    title="Remove Session"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </Modal>

      {/* Operating Hours & Schedule Settings Modal */}
      <Modal
        open={Boolean(settingsLab)}
        onClose={() => setSettingsLab(null)}
        title="Operating Hours &amp; Borrowing Rules"
        subtitle={settingsLab?.name}
      >
        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Opening Time</label>
              <input
                type="time"
                required
                value={settingsForm.operating_open}
                onChange={(e) => setSettingsForm({ ...settingsForm, operating_open: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Closing Time (Night OK)</label>
              <input
                type="time"
                required
                value={settingsForm.operating_close}
                onChange={(e) => setSettingsForm({ ...settingsForm, operating_close: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Return Buffer After Session (mins)</label>
              <input
                type="number"
                min={0}
                required
                value={settingsForm.return_buffer_minutes}
                onChange={(e) => setSettingsForm({ ...settingsForm, return_buffer_minutes: Number(e.target.value) })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Pickup Opens Before Session (mins)</label>
              <input
                type="number"
                min={0}
                required
                value={settingsForm.pickup_window_before_minutes}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, pickup_window_before_minutes: Number(e.target.value) })
                }
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Pickup Grace Expiry (mins)</label>
              <input
                type="number"
                min={1}
                required
                value={settingsForm.pickup_grace_minutes}
                onChange={(e) => setSettingsForm({ ...settingsForm, pickup_grace_minutes: Number(e.target.value) })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Default Max Qty per Request</label>
              <input
                type="number"
                min={1}
                required
                value={settingsForm.max_qty_per_request}
                onChange={(e) => setSettingsForm({ ...settingsForm, max_qty_per_request: Number(e.target.value) })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              />
              <p className="text-[11px] text-slate-400 mt-0.5">Can be overridden per item in Inventory.</p>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-950">
            <strong>Schedule Policy:</strong> Return deadlines are computed from each session&apos;s end time plus the
            return buffer. Pickup windows never open earlier than the laboratory&apos;s opening time.
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSettingsLab(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-sm font-bold">
              Save Settings
            </button>
          </div>
        </form>
      </Modal>

      {/* Create/Edit Lab Modal */}
      <Modal
        open={labModalOpen}
        onClose={() => setLabModalOpen(false)}
        title={editingLab ? 'Edit Laboratory Details' : 'Create New Laboratory'}
        subtitle={editingLab ? editingLab.code : `Automatically accessible to all instructors in ${user?.department || 'your department'}.`}
      >
        <form onSubmit={handleSaveLab} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Laboratory Name"
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
            />
            <input
              required
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
              placeholder="Code (e.g. COMP-LAB-2)"
              className="px-3.5 py-2 rounded-xl border border-slate-200 font-mono text-sm"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <input
              required
              value={form.building}
              onChange={(e) => setForm({ ...form, building: e.target.value })}
              placeholder="Building"
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
            />
            <input
              required
              value={form.room}
              onChange={(e) => setForm({ ...form, room: e.target.value })}
              placeholder="Room"
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
            />
            <input
              required
              value={form.lab_type}
              onChange={(e) => setForm({ ...form, lab_type: e.target.value })}
              placeholder="Type"
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">College / Department (Locked to Your Department)</label>
            <div className="w-full px-3.5 py-2.5 rounded-xl border border-sky-200 bg-sky-50/70 text-sm font-semibold text-sky-800">
              {form.department || user?.department}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              All instructors registered under this department automatically have access to this laboratory without needing a join request.
            </p>
          </div>
          <textarea
            rows={2}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Short description..."
            className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setLabModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-sm font-bold">
              {editingLab ? 'Save Changes' : 'Create Laboratory'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Department Instructors Modal */}
      <Modal
        open={Boolean(membersLab)}
        onClose={() => setMembersLab(null)}
        title={`Department Instructors — ${membersLab?.name || ''}`}
        subtitle={membersLab ? `All verified instructors under ${membersLab.department} share access to this laboratory.` : ''}
        maxWidth="max-w-xl"
      >
        <div className="space-y-2.5">
          {members.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">No verified instructors found for this department.</p>
          ) : (
            members.map((m) => (
              <div key={m.id} className="p-3.5 rounded-xl bg-sky-50/50 border border-sky-100 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-slate-900">{m.full_name}</div>
                  <div className="text-xs text-slate-500">
                    <span className="font-mono font-semibold text-sky-700">{m.employee_id}</span> • {m.email}
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-sky-700 bg-white border border-sky-200 px-2.5 py-0.5 rounded-full">
                  Lab In-charge
                </span>
              </div>
            ))
          )}
        </div>
      </Modal>

      {/* Remove Laboratory Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Remove Laboratory"
        subtitle={deleteTarget ? `${deleteTarget.name} (${deleteTarget.code})` : ''}
      >
        <div className="space-y-4 text-sm text-slate-600">
          <p>
            Are you sure you want to permanently remove <strong className="text-slate-900">{deleteTarget?.name}</strong>?
            This will also remove its scheduled sessions and inventory records.
          </p>
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
            Note: A laboratory cannot be removed while borrowed equipment is still out (Released or Overdue).
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={handleDeleteLab}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-60"
            >
              {deleting ? 'Removing...' : 'Yes, Remove Laboratory'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
