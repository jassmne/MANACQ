import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CalendarDays,
  Clock,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  FlaskConical,
  Settings,
  Sparkles,
  BookOpen,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { Modal } from '../../components/Modal';
import { CHMSU_PROGRAMS, YEAR_LEVELS, SECTIONS } from '../../lib/chmsuOptions';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function formatHHMM(hhmm?: string) {
  if (!hhmm) return '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  return `${h % 12 || 12}:${mStr || '00'} ${h >= 12 ? 'PM' : 'AM'}`;
}

function normalizeCollege(dept?: string | null) {
  if (!dept) return '';
  if (dept === 'Department of Chemistry & Physics') return 'College of Arts and Sciences (CAS)';
  if (dept === 'Department of Electronics & Electrical Engineering') return 'College of Engineering (COE)';
  return dept;
}

interface DraftScheduleRow {
  key: number;
  lab_id: string;
  subject: string;
  section: string;
  day_of_week: string;
  start_time: string;
  end_time: string;
}

export const ScheduleManagement: React.FC = () => {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const isOnboarding = searchParams.get('onboarding') === '1';

  const [labs, setLabs] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [drafts, setDrafts] = useState<DraftScheduleRow[]>([
    { key: 1, lab_id: '', subject: '', section: '', day_of_week: 'Monday', start_time: '08:00', end_time: '11:00' },
  ]);

  // Optional Lab Operating Hours modal
  const [hoursLab, setHoursLab] = useState<any>(null);
  const [hoursForm, setHoursForm] = useState({
    operating_open: '07:00',
    operating_close: '21:00',
    return_buffer_minutes: 15,
    pickup_window_before_minutes: 15,
    pickup_grace_minutes: 10,
    max_qty_per_request: 10,
  });

  const deptCollege = normalizeCollege(user?.department);

  // Put programs matching the instructor's college FIRST in the Section dropdown
  const orderedSectionGroups = useMemo(() => {
    const matching = CHMSU_PROGRAMS.filter((p) => p.college === deptCollege);
    const others = CHMSU_PROGRAMS.filter((p) => p.college !== deptCollege);
    const list = matching.length > 0 ? [...matching, ...others] : CHMSU_PROGRAMS;
    return list.map((prog) => ({
      label: prog.college === deptCollege ? `★ ${prog.label}` : prog.label,
      options: YEAR_LEVELS.flatMap((yr) => SECTIONS.map((sec) => `${prog.code} ${yr}-${sec}`)),
    }));
  }, [deptCollege]);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/labs/schedules/my');
      const deptLabs = res.labs || [];
      setLabs(deptLabs);
      setSchedules(res.schedules || []);
      if (deptLabs.length > 0) {
        const defaultLabId = String(deptLabs[0].id);
        setDrafts((prev) =>
          prev.map((row) => (row.lab_id ? row : { ...row, lab_id: defaultLabId }))
        );
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const addDraftRow = () => {
    const defaultLabId = labs[0] ? String(labs[0].id) : '';
    setDrafts((prev) => [
      ...prev,
      {
        key: Date.now() + Math.random(),
        lab_id: prev[prev.length - 1]?.lab_id || defaultLabId,
        subject: '',
        section: '',
        day_of_week: 'Tuesday',
        start_time: '13:00',
        end_time: '16:00',
      },
    ]);
  };

  const updateDraft = (key: number, field: keyof DraftScheduleRow, value: string) => {
    setDrafts((prev) => prev.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
  };

  const removeDraft = (key: number) => {
    setDrafts((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : prev));
  };

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setSubmitting(true);
    try {
      const payload = drafts.map((d) => ({
        lab_id: Number(d.lab_id || labs[0]?.id),
        subject: d.subject.trim(),
        section: d.section,
        day_of_week: d.day_of_week,
        start_time: d.start_time,
        end_time: d.end_time,
      }));
      const res = await apiRequest('/api/labs/schedules/bulk', {
        method: 'POST',
        body: JSON.stringify({ schedules: payload }),
      });
      setNotice({ type: 'ok', text: res.message });
      if (isOnboarding) {
        setSearchParams({}, { replace: true });
      }
      setDrafts([
        {
          key: Date.now(),
          lab_id: labs[0] ? String(labs[0].id) : '',
          subject: '',
          section: '',
          day_of_week: 'Monday',
          start_time: '08:00',
          end_time: '11:00',
        },
      ]);
      await loadData();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save schedules.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteSchedule = async (labId: number, sessionId: number) => {
    setNotice(null);
    try {
      await apiRequest(`/api/labs/${labId}/sessions/${sessionId}`, { method: 'DELETE' });
      setNotice({ type: 'ok', text: 'Teaching schedule removed.' });
      await loadData();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Could not remove schedule.' });
    }
  };

  const openHoursModal = (lab: any) => {
    setHoursLab(lab);
    setHoursForm({
      operating_open: lab.operating_open || '07:00',
      operating_close: lab.operating_close || '21:00',
      return_buffer_minutes: lab.return_buffer_minutes ?? 15,
      pickup_window_before_minutes: lab.pickup_window_before_minutes ?? 15,
      pickup_grace_minutes: lab.pickup_grace_minutes ?? 10,
      max_qty_per_request: lab.max_qty_per_request ?? 10,
    });
  };

  const handleSaveHours = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hoursLab) return;
    try {
      const res = await apiRequest(`/api/labs/${hoursLab.id}/settings`, {
        method: 'PUT',
        body: JSON.stringify(hoursForm),
      });
      setNotice({ type: 'ok', text: res.message });
      setHoursLab(null);
      await loadData();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update operating hours.' });
    }
  };

  const mySchedules = schedules.filter((s) => s.is_mine);
  const colleagueSchedules = schedules.filter((s) => !s.is_mine);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">My Teaching Schedules</h1>
          <p className="text-sm text-slate-500 mt-1">
            Automatically linked to <strong className="text-sky-700">{user?.department}</strong>. Add all subjects,
            sections, days, and class times you teach — students will only see their own section&apos;s scheduled time to
            borrow items.
          </p>
        </div>
      </div>

      {/* Onboarding Banner for Newly Registered Instructors */}
      {isOnboarding && (
        <div className="p-4 rounded-2xl bg-sky-50 border border-sky-200 flex items-start gap-3">
          <Sparkles className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
          <div>
            <div className="text-sm font-extrabold text-slate-900">
              Welcome, {user?.full_name}! Set Up Your Teaching Schedules
            </div>
            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
              Your account already has automatic access to <strong>{labs.map((l) => l.name).join(', ') || user?.department}</strong>.
              Enter all the class schedules and sections you handle below (click <strong>+ Add Another Schedule</strong> to
              add multiple classes at once). Students in those sections will immediately see their scheduled borrowing
              times when they log in.
            </p>
          </div>
        </div>
      )}

      {notice && (
        <div
          className={`p-3.5 rounded-xl text-xs font-semibold flex items-center gap-2 ${
            notice.type === 'ok'
              ? 'bg-sky-50 text-sky-900 border border-sky-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          {notice.text}
        </div>
      )}

      {/* Department Laboratories Strip */}
      {labs.length > 0 && (
        <div className="bg-white rounded-2xl border border-sky-100 p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-sky-600 mb-2.5 flex items-center gap-1.5">
            <FlaskConical className="w-4 h-4" /> Your Department Laboratories ({labs.length})
          </div>
          <div className="flex flex-wrap gap-2.5">
            {labs.map((lab) => (
              <div
                key={lab.id}
                className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-sky-50/70 border border-sky-100 text-xs"
              >
                <div>
                  <div className="font-bold text-slate-900">
                    {lab.name} <span className="font-mono text-[11px] text-sky-600">({lab.code})</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {lab.building} • Room {lab.room} • Open {formatHHMM(lab.operating_open)} – {formatHHMM(lab.operating_close)} (+{lab.return_buffer_minutes}m return buffer)
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openHoursModal(lab)}
                  className="p-1.5 rounded-lg bg-white border border-sky-200 text-slate-600 hover:text-sky-700 hover:bg-sky-50"
                  title="Edit Lab Operating Hours"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Multi-Schedule Input Form */}
      <form onSubmit={handleSaveAll} className="bg-white rounded-2xl border border-sky-100 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-sky-500" />
              Add Class Schedules ({drafts.length} {drafts.length === 1 ? 'row' : 'rows'})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Input one or multiple schedules for the sections you teach. Students can only borrow equipment during the
              times scheduled for their exact section.
            </p>
          </div>
          <button
            type="button"
            onClick={addDraftRow}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-xs font-bold self-start sm:self-auto transition"
          >
            <Plus className="w-4 h-4" /> Add Another Schedule
          </button>
        </div>

        <div className="space-y-3">
          {drafts.map((row, index) => (
            <div
              key={row.key}
              className="p-4 rounded-2xl bg-sky-50/40 border border-sky-100 space-y-3 relative"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-sky-700">
                  Schedule #{index + 1}
                </span>
                {drafts.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeDraft(row.key)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:underline"
                  >
                    <X className="w-3.5 h-3.5" /> Remove Row
                  </button>
                )}
              </div>

              <div className={`grid gap-3 ${labs.length > 1 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                {labs.length > 1 && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Laboratory</label>
                    <select
                      required
                      value={row.lab_id}
                      onChange={(e) => updateDraft(row.key, 'lab_id', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold focus:border-sky-400 outline-none"
                    >
                      {labs.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name} ({formatHHMM(l.operating_open)}–{formatHHMM(l.operating_close)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Subject / Course Title</label>
                  <input
                    type="text"
                    required
                    value={row.subject}
                    onChange={(e) => updateDraft(row.key, 'subject', e.target.value)}
                    placeholder="e.g., IS 201 Database Systems"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:border-sky-400 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Section Taught</label>
                  <select
                    required
                    value={row.section}
                    onChange={(e) => updateDraft(row.key, 'section', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold focus:border-sky-400 outline-none"
                  >
                    <option value="">Select Section (e.g., BSIS 2-A)...</option>
                    {orderedSectionGroups.map((group) => (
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
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Day of Week</label>
                  <select
                    value={row.day_of_week}
                    onChange={(e) => updateDraft(row.key, 'day_of_week', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold focus:border-sky-400 outline-none"
                  >
                    {DAYS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Start Time</label>
                  <input
                    type="time"
                    required
                    value={row.start_time}
                    onChange={(e) => updateDraft(row.key, 'start_time', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:border-sky-400 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">End Time</label>
                  <input
                    type="time"
                    required
                    value={row.end_time}
                    onChange={(e) => updateDraft(row.key, 'end_time', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:border-sky-400 outline-none"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={addDraftRow}
            className="text-xs font-bold text-sky-600 hover:underline inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> Add another class time
          </button>
          <button
            type="submit"
            disabled={submitting || labs.length === 0}
            className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-600 disabled:bg-slate-300 text-white text-xs font-bold shadow-xs transition"
          >
            {submitting
              ? 'Saving Schedules...'
              : drafts.length > 1
                ? `Save All ${drafts.length} Schedules`
                : 'Save Teaching Schedule'}
          </button>
        </div>
      </form>

      {/* My Posted Schedules */}
      <div className="bg-white rounded-2xl border border-sky-100 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-sky-600" />
            <h2 className="text-base font-bold text-slate-900">
              My Posted Teaching Schedules ({mySchedules.length})
            </h2>
          </div>
          <span className="text-xs text-slate-500">Visible to students in each listed section</span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading schedules...</div>
        ) : mySchedules.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            You have not posted any teaching schedules yet. Use the form above to add your classes and sections.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {mySchedules.map((s) => (
              <div key={s.id} className="px-6 py-4 flex items-center justify-between gap-4 hover:bg-sky-50/30">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-extrabold text-slate-900">{s.subject}</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-700 text-xs font-bold">
                      {s.section}
                    </span>
                    <span className="text-xs font-semibold text-slate-500">{s.lab_name}</span>
                  </div>
                  <div className="text-xs text-slate-600 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-sky-500" />
                    <strong>{s.day_of_week}</strong> • {formatHHMM(s.start_time)} – {formatHHMM(s.end_time)}
                  </div>
                </div>
                <button
                  onClick={() => handleDeleteSchedule(s.lab_id, s.id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Other Instructors' Schedules in Same Department */}
      {colleagueSchedules.length > 0 && (
        <div className="bg-white rounded-2xl border border-sky-100 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-800">
              Other Posted Schedules in {user?.department} ({colleagueSchedules.length})
            </h2>
            <span className="text-[11px] text-slate-400">Reference to avoid time overlap</span>
          </div>
          <div className="divide-y divide-slate-100">
            {colleagueSchedules.map((s) => (
              <div key={s.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-slate-800">{s.subject}</span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold">
                      {s.section}
                    </span>
                    <span className="text-[11px] text-slate-500">{s.lab_name}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {s.day_of_week} • {formatHHMM(s.start_time)} – {formatHHMM(s.end_time)} • Instructor:{' '}
                    <strong>{s.instructor_name || 'Department Faculty'}</strong>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Lab Operating Hours Settings Modal */}
      <Modal
        open={Boolean(hoursLab)}
        onClose={() => setHoursLab(null)}
        title="Laboratory Operating Hours &amp; Borrowing Rules"
        subtitle={hoursLab?.name}
      >
        <form onSubmit={handleSaveHours} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Opening Time</label>
              <input
                type="time"
                required
                value={hoursForm.operating_open}
                onChange={(e) => setHoursForm({ ...hoursForm, operating_open: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Closing Time (Night OK)</label>
              <input
                type="time"
                required
                value={hoursForm.operating_close}
                onChange={(e) => setHoursForm({ ...hoursForm, operating_close: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Return Buffer After Session (mins)</label>
              <input
                type="number"
                min={0}
                required
                value={hoursForm.return_buffer_minutes}
                onChange={(e) => setHoursForm({ ...hoursForm, return_buffer_minutes: Number(e.target.value) })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Pickup Grace Expiry (mins)</label>
              <input
                type="number"
                min={1}
                required
                value={hoursForm.pickup_grace_minutes}
                onChange={(e) => setHoursForm({ ...hoursForm, pickup_grace_minutes: Number(e.target.value) })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setHoursLab(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-sm font-bold">
              Save Hours
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
