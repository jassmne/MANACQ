import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  Settings,
  Users,
  Edit3,
  UserPlus,
  Crown,
  Trash2,
  Check,
  X,
  Building2,
  CalendarDays,
  Clock,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { LabMember, LabSession, Laboratory } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { StatusBadge } from '../../components/StatusBadge';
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
  const { refreshUser, policy } = useAuth();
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
    lab_type: 'Chemistry',
    description: '',
    operating_open: '07:00',
    operating_close: '21:00',
  });

  // Operating Hours & Schedule Settings Modal (NO fixed 5PM return or borrowing cutoff!)
  const [settingsLab, setSettingsLab] = useState<Laboratory | null>(null);
  const [settingsForm, setSettingsForm] = useState({
    operating_open: '07:00',
    operating_close: '21:00',
    return_buffer_minutes: 15,
    pickup_window_before_minutes: 15,
    pickup_grace_minutes: 10,
    max_qty_per_request: 10,
    warning_policy_note: '',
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

  // Members & Join Requests Modal
  const [membersLab, setMembersLab] = useState<Laboratory | null>(null);
  const [members, setMembers] = useState<LabMember[]>([]);
  const [myRole, setMyRole] = useState<'primary' | 'co_in_charge'>('co_in_charge');

  // Join Request Modal
  const [joinTarget, setJoinTarget] = useState<Laboratory | null>(null);
  const [joinNote, setJoinNote] = useState('');

  // Remove Laboratory Modal (Primary In-charge only)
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
      lab_type: 'Chemistry',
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
      warning_policy_note: lab.warning_policy_note || '',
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
    setMyRole(res.my_role);
  };

  const handleDecideJoin = async (membershipId: number, decision: 'approve' | 'reject') => {
    if (!membersLab) return;
    try {
      const res = await apiRequest(`/api/labs/${membersLab.id}/members/${membershipId}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      flash('ok', res.message);
      await openMembers(membersLab);
      loadLabs();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleRemoveMember = async (membershipId: number) => {
    if (!membersLab || !window.confirm('Remove this co-in-charge from the laboratory?')) return;
    try {
      const res = await apiRequest(`/api/labs/${membersLab.id}/members/${membershipId}`, { method: 'DELETE' });
      flash('ok', res.message);
      await openMembers(membersLab);
      loadLabs();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to remove member.');
    }
  };

  const handleTransferPrimary = async (membershipId: number, name: string) => {
    if (!membersLab || !window.confirm(`Transfer Primary In-charge role of ${membersLab.name} to ${name}?`)) return;
    try {
      const res = await apiRequest(`/api/labs/${membersLab.id}/transfer-primary`, {
        method: 'POST',
        body: JSON.stringify({ membership_id: membershipId }),
      });
      flash('ok', res.message);
      await openMembers(membersLab);
      await loadLabs();
      await refreshUser();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Transfer failed.');
    }
  };

  const handleRequestJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinTarget) return;
    try {
      const res = await apiRequest(`/api/labs/${joinTarget.id}/join`, {
        method: 'POST',
        body: JSON.stringify({ request_note: joinNote }),
      });
      flash('ok', res.message);
      setJoinTarget(null);
      setJoinNote('');
      loadLabs();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not send join request.');
    }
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

  const myLabs = labs.filter((l) => l.my_membership?.status === 'active');
  const otherLabs = labs.filter((l) => l.my_membership?.status !== 'active');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Laboratory Management &amp; Schedules</h1>
          <p className="text-sm text-slate-500 mt-1">
            Configure Operating Hours (including evening classes), manage class Sessions, approve join requests, and manage labs.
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

      {/* My Assigned Laboratories */}
      <div>
        <h2 className="text-base font-bold text-slate-900 mb-3">My Assigned Laboratories ({myLabs.length})</h2>
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading laboratories...</div>
        ) : myLabs.length === 0 ? (
          <div className="bg-white rounded-2xl border border-sky-100 p-8 text-center text-sm text-slate-500">
            You do not manage any laboratories yet. Create one above or request to join an existing lab below.
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-4">
            {myLabs.map((lab) => (
              <div key={lab.id} className="bg-white rounded-2xl border border-sky-100 p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs font-bold text-sky-600">{lab.code}</span>
                      <h3 className="text-lg font-extrabold text-slate-900 mt-0.5">{lab.name}</h3>
                    </div>
                    <StatusBadge status={lab.my_membership?.role || 'co_in_charge'} />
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
                    <Users className="w-3.5 h-3.5" /> Team ({lab.in_charges.length})
                    {lab.pending_join_count > 0 && (
                      <span className="ml-1 px-1.5 rounded-full bg-rose-500 text-white text-[10px]">
                        +{lab.pending_join_count}
                      </span>
                    )}
                  </button>
                  {lab.my_membership?.role === 'primary' && (
                    <button
                      onClick={() => setDeleteTarget(lab)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-xs font-bold text-rose-700 border border-rose-200 ml-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Other Campus Laboratories */}
      <div>
        <h2 className="text-base font-bold text-slate-900 mb-3">Other Campus Laboratories ({otherLabs.length})</h2>
        {otherLabs.length === 0 ? (
          <div className="bg-white rounded-2xl border border-sky-100 p-6 text-sm text-slate-500">
            You are already an active member of every registered laboratory.
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {otherLabs.map((lab) => {
              const isPending = lab.my_membership?.status === 'pending';
              return (
                <div key={lab.id} className="bg-white rounded-2xl border border-sky-100 p-5 flex flex-col justify-between">
                  <div>
                    <div className="text-xs font-mono font-bold text-sky-600">{lab.code}</div>
                    <h3 className="text-base font-bold text-slate-900 mt-0.5">{lab.name}</h3>
                    <div className="text-xs text-slate-500 mt-1">
                      {lab.building} • Room {lab.room} • {formatHHMM(lab.operating_open)}–{formatHHMM(lab.operating_close)}
                    </div>
                    <div className="text-xs text-slate-600 mt-2">
                      Primary In-charge: <strong>{lab.primary_in_charge?.full_name || 'N/A'}</strong>
                    </div>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100">
                    {isPending ? (
                      <StatusBadge status="pending" className="w-full justify-center py-1.5" />
                    ) : (
                      <button
                        onClick={() => setJoinTarget(lab)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-xs font-bold"
                      >
                        <UserPlus className="w-3.5 h-3.5" /> Request to Join Lab
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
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
                placeholder="Subject (e.g., Physics 101)"
                className="px-3 py-2 rounded-xl border border-sky-200 bg-white text-xs"
              />
              <select
                required
                value={sesForm.section}
                onChange={(e) => setSesForm({ ...sesForm, section: e.target.value })}
                className="px-3 py-2 rounded-xl border border-sky-200 bg-white text-xs"
              >
                <option value="">Select Section (e.g., BSEE 2-A)...</option>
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
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Default Max Qty per Request
              </label>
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

          <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-950 space-y-1.5">
            <div>
              <strong>Schedule Policy:</strong> Return deadlines are computed from each session&apos;s end time plus the
              return buffer. Pickup windows never open earlier than the laboratory&apos;s opening time.
            </div>
            <div className="pt-1.5 border-t border-sky-200/70 flex items-center justify-between gap-2 flex-wrap">
              <span>
                <strong>School-Wide Warning Policy:</strong> Restricted at{' '}
                <strong>{policy?.restriction_threshold ?? 3}</strong> warnings ({policy?.restriction_days ?? 7} days) •
                Banned at <strong>{policy?.ban_threshold ?? 5}</strong> warnings.
              </span>
              <Link
                to="/instructor/warnings"
                onClick={() => setSettingsLab(null)}
                className="font-bold text-sky-700 hover:underline whitespace-nowrap"
              >
                Configure Policy →
              </Link>
            </div>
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
        subtitle={editingLab ? editingLab.code : 'Creator automatically becomes Primary In-charge.'}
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
              placeholder="Code (e.g. BIO-LAB)"
              className="px-3.5 py-2 rounded-xl border border-slate-200 font-mono text-sm"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <input
              required
              value={form.building}
              onChange={(e) => setForm({ ...form, building: e.target.value })}
              placeholder="Building"
              className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
            <input
              required
              value={form.room}
              onChange={(e) => setForm({ ...form, room: e.target.value })}
              placeholder="Room"
              className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
            <input
              required
              value={form.lab_type}
              onChange={(e) => setForm({ ...form, lab_type: e.target.value })}
              placeholder="Type"
              className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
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

      {/* Members & Join Requests Modal */}
      <Modal
        open={Boolean(membersLab)}
        onClose={() => setMembersLab(null)}
        title={`Lab In-charges & Join Requests — ${membersLab?.name || ''}`}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          {members.filter((m) => m.status === 'pending').length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase text-amber-800">Pending Join Requests</div>
              {members
                .filter((m) => m.status === 'pending')
                .map((m) => (
                  <div key={m.id} className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-slate-900">
                        {m.full_name} ({m.employee_id})
                      </div>
                      <div className="text-xs text-slate-600">{m.request_note}</div>
                    </div>
                    {myRole === 'primary' && (
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleDecideJoin(m.id, 'approve')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-500 text-white text-xs font-bold"
                        >
                          <Check className="w-3.5 h-3.5" /> Approve
                        </button>
                        <button
                          onClick={() => handleDecideJoin(m.id, 'reject')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold"
                        >
                          <X className="w-3.5 h-3.5" /> Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
            </div>
          )}

          <div className="space-y-2">
            <div className="text-xs font-bold uppercase text-slate-500">Active In-charges</div>
            {members
              .filter((m) => m.status === 'active')
              .map((m) => (
                <div key={m.id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{m.full_name}</span>
                      <StatusBadge status={m.role} />
                    </div>
                    <div className="text-xs text-slate-500">
                      {m.employee_id} • {m.email}
                    </div>
                  </div>
                  {myRole === 'primary' && m.role === 'co_in_charge' && (
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleTransferPrimary(m.id, m.full_name)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-50 text-sky-700 border border-sky-200 text-xs font-bold"
                      >
                        <Crown className="w-3.5 h-3.5" /> Make Primary
                      </button>
                      <button
                        onClick={() => handleRemoveMember(m.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    </div>
                  )}
                </div>
              ))}
          </div>
        </div>
      </Modal>

      {/* Request Join Modal */}
      <Modal
        open={Boolean(joinTarget)}
        onClose={() => setJoinTarget(null)}
        title={`Request to Join ${joinTarget?.name || ''}`}
      >
        <form onSubmit={handleRequestJoin} className="space-y-4">
          <textarea
            rows={3}
            value={joinNote}
            onChange={(e) => setJoinNote(e.target.value)}
            placeholder="Message for Primary In-charge (optional)..."
            className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setJoinTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-sky-500 text-white text-sm font-bold">
              Send Join Request
            </button>
          </div>
        </form>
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
