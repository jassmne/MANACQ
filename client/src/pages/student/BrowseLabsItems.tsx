import React, { useEffect, useState, useMemo } from 'react';
import {
  Search,
  FlaskConical,
  Clock,
  Users,
  CalendarDays,
  AlertTriangle,
  CheckCircle2,
  MapPin,
  Package,
  Sparkles,
  FileText,
  Info,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { InventoryItem, LabSession, Laboratory } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { StatusBadge } from '../../components/StatusBadge';
import { Modal } from '../../components/Modal';
import { CHMSU_SECTION_GROUPS } from '../../lib/chmsuOptions';

function formatHHMM(hhmm?: string) {
  if (!hhmm) return '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${mStr || '00'} ${ampm}`;
}

function getNextDateForWeekday(dayName: string): string {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const targetIdx = days.indexOf(dayName);
  const now = new Date();
  const d = new Date(now);
  const diff = (targetIdx - now.getDay() + 7) % 7 || 7;
  d.setDate(now.getDate() + diff);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function buildIso(dateStr: string, hhmm: string): string {
  const [y, mo, d] = dateStr.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  return new Date(y, mo - 1, d, h, mi, 0, 0).toISOString();
}

export const BrowseLabsItems: React.FC = () => {
  const { user } = useAuth();
  const [labs, setLabs] = useState<Laboratory[]>([]);
  const [selectedLabId, setSelectedLabId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<'equipment' | 'consumable'>('equipment');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Schedule picker state (for Equipment tab)
  const [scheduleMode, setScheduleMode] = useState<'session' | 'custom'>('session');
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [customStart, setCustomStart] = useState('09:00');
  const [customEnd, setCustomEnd] = useState('11:00');

  // Optional session link for Consumables
  const [consumableSessionId, setConsumableSessionId] = useState<string>('');

  // Details & Request Modals
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailData, setDetailData] = useState<any>(null);
  const [requestItem, setRequestItem] = useState<InventoryItem | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [purpose, setPurpose] = useState('');
  const [isGroup, setIsGroup] = useState(false);
  const [groupSection, setGroupSection] = useState(user?.program_section || '');
  const [groupSubject, setGroupSubject] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const selectedLab = useMemo(() => labs.find((l) => l.id === selectedLabId) || null, [labs, selectedLabId]);
  const selectedSession = useMemo(
    () => selectedLab?.sessions?.find((s) => s.id === selectedSessionId) || null,
    [selectedLab, selectedSessionId]
  );

  // Compute active [windowStart, windowEnd] ISO for live time-based DB availability!
  const activeWindow = useMemo(() => {
    if (activeTab !== 'equipment' || !selectedLab) return null;
    if (scheduleMode === 'session' && selectedSession) {
      return {
        start: buildIso(selectedDate, selectedSession.start_time),
        end: buildIso(selectedDate, selectedSession.end_time),
        label: `${selectedSession.subject} (${selectedSession.section}) • ${selectedDate} ${formatHHMM(
          selectedSession.start_time
        )}–${formatHHMM(selectedSession.end_time)}`,
      };
    }
    if (scheduleMode === 'custom' && selectedDate && customStart && customEnd && customEnd > customStart) {
      return {
        start: buildIso(selectedDate, customStart),
        end: buildIso(selectedDate, customEnd),
        label: `Practice / Individual • ${selectedDate} ${formatHHMM(customStart)}–${formatHHMM(customEnd)}`,
      };
    }
    return null;
  }, [activeTab, selectedLab, scheduleMode, selectedSession, selectedDate, customStart, customEnd]);

  // Initial load of labs
  useEffect(() => {
    apiRequest('/api/labs').then((res) => {
      const list: Laboratory[] = res.labs || [];
      setLabs(list);
      if (list.length > 0) {
        selectLaboratory(list[0]);
      }
    });
  }, []);

  const selectLaboratory = (lab: Laboratory) => {
    setSelectedLabId(lab.id);
    setConsumableSessionId('');
    if (lab.sessions && lab.sessions.length > 0) {
      setScheduleMode('session');
      const first = lab.sessions[0];
      setSelectedSessionId(first.id);
      setSelectedDate(getNextDateForWeekday(first.day_of_week));
    } else {
      setScheduleMode('custom');
      setSelectedSessionId(null);
      setSelectedDate(new Date().toISOString().slice(0, 10));
    }
  };

  const handleChooseSession = (ses: LabSession) => {
    setScheduleMode('session');
    setSelectedSessionId(ses.id);
    setSelectedDate(getNextDateForWeekday(ses.day_of_week));
  };

  // Load items with live time-window availability whenever lab, tab, or time slot changes
  const loadItems = async () => {
    if (!selectedLabId) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      qs.set('lab_id', String(selectedLabId));
      qs.set('item_type', activeTab);
      if (search.trim()) qs.set('search', search.trim());
      if (activeWindow) {
        qs.set('window_start', activeWindow.start);
        qs.set('window_end', activeWindow.end);
      }
      const res = await apiRequest(`/api/inventory?${qs.toString()}`);
      setItems(res.items || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadItems();
  }, [selectedLabId, activeTab, activeWindow?.start, activeWindow?.end]);

  const openDetails = async (item: InventoryItem) => {
    setDetailOpen(true);
    setDetailData(null);
    const qs = activeWindow
      ? `?window_start=${encodeURIComponent(activeWindow.start)}&window_end=${encodeURIComponent(activeWindow.end)}`
      : '';
    const res = await apiRequest(`/api/inventory/${item.id}${qs}`);
    setDetailData(res);
  };

  const openRequestModal = (item: InventoryItem) => {
    setRequestItem(item);
    setQuantity(1);
    setPurpose(
      item.item_type === 'equipment' && selectedSession
        ? `${selectedSession.subject} laboratory activity`
        : ''
    );
    setIsGroup(Boolean(selectedSession));
    setGroupSection(selectedSession?.section || user?.program_section || '');
    setGroupSubject(selectedSession?.subject || '');
    setFeedback(null);
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestItem) return;
    setSubmitting(true);
    setFeedback(null);

    try {
      const payload: any = {
        item_id: requestItem.id,
        quantity: Number(quantity),
        purpose,
        is_group_request: isGroup,
        group_section: groupSection,
        group_subject: groupSubject,
      };

      if (requestItem.item_type === 'equipment') {
        if (!activeWindow) {
          setFeedback({ type: 'err', text: 'Please select a class session or custom time window first.' });
          setSubmitting(false);
          return;
        }
        payload.session_id = scheduleMode === 'session' ? selectedSessionId : null;
        payload.window_start = activeWindow.start;
        payload.window_end = activeWindow.end;
      } else {
        payload.session_id = consumableSessionId ? Number(consumableSessionId) : null;
      }

      const res = await apiRequest('/api/requests', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setFeedback({ type: 'ok', text: res.message });
      setTimeout(() => {
        setRequestItem(null);
        loadItems();
      }, 1100);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Request failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const isRestricted = user?.eligibility_status !== 'Eligible';

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Browse Labs &amp; Borrow Items</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Pick a laboratory, select your class session (or practice time), and borrow equipment or request supplies in seconds.
        </p>
      </div>

      {/* STEP 1: Interactive 7-Lab Selector Pills */}
      <div className="bg-white rounded-2xl border border-sky-100 p-4">
        <div className="text-xs font-bold uppercase tracking-wider text-sky-600 mb-2.5 flex items-center gap-1.5">
          <FlaskConical className="w-4 h-4" /> Step 1: Choose Laboratory
        </div>
        <div className="flex flex-wrap gap-2">
          {labs.map((lab) => {
            const active = lab.id === selectedLabId;
            return (
              <button
                key={lab.id}
                onClick={() => selectLaboratory(lab)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition text-left ${active
                    ? 'bg-sky-500 text-white border-sky-500 shadow-xs'
                    : 'bg-sky-50/50 text-slate-700 border-sky-100 hover:bg-sky-100/70'
                  }`}
              >
                <div>{lab.name}</div>
                <div className={`text-[10px] font-medium mt-0.5 ${active ? 'text-sky-100' : 'text-slate-500'}`}>
                  {formatHHMM(lab.operating_open)} – {formatHHMM(lab.operating_close)}
                </div>
              </button>
            );
          })}
        </div>

        {selectedLab && (
          <div className="mt-3 pt-3 border-t border-sky-50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-sky-500" />
              <strong>{selectedLab.name}</strong> • {selectedLab.building} ({selectedLab.room})
            </span>
            <span>
              In-charge: <strong className="text-slate-800">{selectedLab.primary_in_charge?.full_name}</strong> • Return
              buffer: <strong>+{selectedLab.return_buffer_minutes} mins</strong> after session end
            </span>
          </div>
        )}
      </div>

      {/* STEP 2: Equipment vs Consumables Toggle + Interactive Schedule Picker */}
      <div className="bg-white rounded-2xl border border-sky-100 p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex p-1 rounded-xl bg-sky-50 border border-sky-100">
            <button
              onClick={() => setActiveTab('equipment')}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition ${activeTab === 'equipment' ? 'bg-white text-sky-600 shadow-xs' : 'text-slate-500 hover:text-sky-700'
                }`}
            >
              Equipment (Borrow &amp; Return)
            </button>
            <button
              onClick={() => setActiveTab('consumable')}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition ${activeTab === 'consumable' ? 'bg-white text-sky-600 shadow-xs' : 'text-slate-500 hover:text-sky-700'
                }`}
            >
              Consumables (Supplies — No Return)
            </button>
          </div>

          <div className="relative flex-1 sm:max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadItems()}
              placeholder={`Search ${activeTab === 'equipment' ? 'equipment' : 'consumables'}...`}
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-sky-400 outline-none"
            />
          </div>
        </div>

        {/* Schedule Picker ONLY for Equipment */}
        {activeTab === 'equipment' && selectedLab && (
          <div className="p-4 rounded-2xl bg-sky-50/60 border border-sky-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-sky-800 flex items-center gap-1.5">
                <CalendarDays className="w-4 h-4 text-sky-500" />
                Step 2: Pick Your Session or Time Window (Live availability updates per time slot!)
              </div>
              <div className="inline-flex rounded-lg bg-white border border-sky-200 p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setScheduleMode('session')}
                  className={`px-2.5 py-1 rounded-md transition ${scheduleMode === 'session' ? 'bg-sky-500 text-white' : 'text-slate-600'
                    }`}
                >
                  Class Session
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleMode('custom')}
                  className={`px-2.5 py-1 rounded-md transition ${scheduleMode === 'custom' ? 'bg-sky-500 text-white' : 'text-slate-600'
                    }`}
                >
                  Practice / Individual
                </button>
              </div>
            </div>

            {scheduleMode === 'session' ? (
              selectedLab.sessions.length === 0 ? (
                <div className="text-xs text-slate-500">
                  No class sessions posted for this lab yet. Switch to <strong>Practice / Individual</strong> to pick any
                  time within operating hours ({formatHHMM(selectedLab.operating_open)} –{' '}
                  {formatHHMM(selectedLab.operating_close)}).
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {selectedLab.sessions.map((ses) => {
                      const active = ses.id === selectedSessionId;
                      return (
                        <button
                          key={ses.id}
                          type="button"
                          onClick={() => handleChooseSession(ses)}
                          className={`p-3 rounded-xl border text-left transition ${active
                              ? 'bg-white border-sky-500 ring-2 ring-sky-100'
                              : 'bg-white/70 border-sky-100 hover:border-sky-300'
                            }`}
                        >
                          <div className="text-xs font-extrabold text-slate-900">{ses.subject}</div>
                          <div className="text-[11px] text-sky-700 font-semibold">{ses.section}</div>
                          <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                            <Clock className="w-3 h-3 text-sky-500" />
                            {ses.day_of_week} • {formatHHMM(ses.start_time)} – {formatHHMM(ses.end_time)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <label className="font-semibold text-slate-700">Session Date:</label>
                    <input
                      type="date"
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      className="px-3 py-1.5 rounded-lg border border-sky-200 bg-white text-xs font-semibold"
                    />
                    {activeWindow && (
                      <span className="text-sky-700 font-semibold">
                        Return deadline: Session end + {selectedLab.return_buffer_minutes} mins buffer
                      </span>
                    )}
                  </div>
                </div>
              )
            ) : (
              <div className="flex flex-wrap items-end gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Date</label>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-sky-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Start Time</label>
                  <input
                    type="time"
                    min={selectedLab.operating_open}
                    max={selectedLab.operating_close}
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-sky-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">End Time</label>
                  <input
                    type="time"
                    min={selectedLab.operating_open}
                    max={selectedLab.operating_close}
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-sky-200 bg-white"
                  />
                </div>
                <div className="text-[11px] text-sky-700 font-medium pb-1.5">
                  Operating Hours: {formatHHMM(selectedLab.operating_open)} – {formatHHMM(selectedLab.operating_close)}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Consumables Info Banner */}
        {activeTab === 'consumable' && (
          <div className="p-3.5 rounded-xl bg-sky-50/70 border border-sky-100 text-xs text-sky-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-500 shrink-0" />
            <span>
              <strong>Consumables need no schedule or return.</strong> Stock is issued once approved by your Lab
              In-charge (you may optionally link a session for class tracking).
            </span>
          </div>
        )}
      </div>

      {/* STEP 3: Simple Interactive Items Grid */}
      {loading ? (
        <div className="p-10 text-center text-sm text-slate-500">Checking live availability...</div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-2xl border border-sky-100 p-10 text-center text-sm text-slate-500">
          No {activeTab === 'equipment' ? 'equipment' : 'consumables'} found in this laboratory.
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item) => {
            const availQty =
              item.item_type === 'equipment'
                ? item.window_available_qty ?? item.available_qty
                : item.available_qty;
            const totalCap = item.window_capacity ?? item.total_qty;
            const outForSlot = availQty <= 0;

            return (
              <div
                key={item.id}
                className="bg-white rounded-2xl border border-sky-100 p-5 flex flex-col justify-between hover:border-sky-300 transition"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-500">{item.category}</span>
                    <StatusBadge status={outForSlot ? 'Out of Stock' : item.stock_status} />
                  </div>

                  <h3 className="text-base font-extrabold text-slate-900 mt-1.5">{item.name}</h3>

                  <div className="mt-3 p-3 rounded-xl bg-sky-50/60 border border-sky-100 flex items-center justify-between text-xs">
                    <span className="text-slate-600 flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5 text-sky-500" />
                      {item.item_type === 'equipment' ? 'Available for this slot' : 'Stock available'}
                    </span>
                    <span className="font-extrabold text-sky-700 text-sm">
                      {availQty}
                      {item.item_type === 'equipment' ? ` / ${totalCap}` : ''} {item.unit}
                    </span>
                  </div>

                  {item.item_type === 'equipment' && (item.window_reserved_qty || 0) > 0 && (
                    <div className="text-[11px] text-amber-700 font-semibold mt-1.5">
                      {item.window_reserved_qty} {item.unit} already reserved during this time window
                    </div>
                  )}

                  {item.safety_note && (
                    <div className="mt-2 p-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                      <span className="line-clamp-2">{item.safety_note}</span>
                    </div>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-2">
                  <button
                    onClick={() => openDetails(item)}
                    className="px-3 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Info className="w-3.5 h-3.5" /> Info
                  </button>
                  <button
                    disabled={isRestricted || outForSlot}
                    onClick={() => openRequestModal(item)}
                    className="flex-1 py-2 px-3 rounded-xl bg-sky-500 hover:bg-sky-600 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold transition"
                  >
                    {isRestricted
                      ? user?.eligibility_status
                      : outForSlot
                        ? 'Unavailable in Slot'
                        : item.item_type === 'equipment'
                          ? 'Borrow Item'
                          : 'Request Supply'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Item Info Modal */}
      <Modal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title={detailData?.item?.name || 'Item Info'}
        subtitle={detailData?.item ? `${detailData.item.lab_name} • ${detailData.item.storage_location}` : ''}
      >
        {!detailData ? (
          <div className="py-8 text-center text-sm text-slate-500">Loading...</div>
        ) : (
          <div className="space-y-4 text-xs">
            <p className="text-sm text-slate-600">{detailData.item.description}</p>
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-sky-50/50 border border-sky-100">
              <div>
                <div className="text-slate-500">Operating Hours</div>
                <div className="font-bold text-slate-900 mt-0.5">
                  {formatHHMM(detailData.item.operating_open)} – {formatHHMM(detailData.item.operating_close)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Pickup Grace / Return Buffer</div>
                <div className="font-bold text-slate-900 mt-0.5">
                  {detailData.item.pickup_grace_minutes}m grace • +{detailData.item.return_buffer_minutes}m buffer
                </div>
              </div>
            </div>
            {detailData.attachments?.length > 0 && (
              <div className="space-y-1.5">
                <div className="font-bold text-slate-500 uppercase">Manuals / Safety Data Sheets</div>
                {detailData.attachments.map((a: any) => (
                  <a
                    key={a.id}
                    href={a.file_path}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 text-sky-700 font-semibold hover:bg-sky-50"
                  >
                    <FileText className="w-4 h-4" /> {a.title} ({a.doc_type})
                  </a>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Simple Borrow / Request Modal */}
      <Modal
        open={Boolean(requestItem)}
        onClose={() => setRequestItem(null)}
        title={requestItem?.item_type === 'equipment' ? `Borrow ${requestItem.name}` : `Request ${requestItem?.name}`}
        subtitle={
          requestItem
            ? `${requestItem.lab_name} • Max ${requestItem.effective_max_qty ?? requestItem.max_qty_per_request} ${requestItem.unit} per request`
            : ''
        }
      >
        {requestItem && (
          <form onSubmit={handleSubmitRequest} className="space-y-4">
            {feedback && (
              <div
                className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${feedback.type === 'ok'
                    ? 'bg-sky-50 text-sky-900 border border-sky-200'
                    : 'bg-rose-50 text-rose-800 border border-rose-200'
                  }`}
              >
                {feedback.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                {feedback.text}
              </div>
            )}

            {requestItem.item_type === 'equipment' && activeWindow && (
              <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs space-y-1">
                <div className="font-bold text-sky-900">Selected Schedule</div>
                <div className="text-slate-700 font-semibold">{activeWindow.label}</div>
                <div className="text-slate-500">
                  Available in this window:{' '}
                  <strong className="text-sky-700">
                    {requestItem.window_available_qty ?? requestItem.available_qty} {requestItem.unit}
                  </strong>{' '}
                  • Return by session end + {requestItem.return_buffer_minutes} mins
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Quantity ({requestItem.unit})</label>
                <input
                  type="number"
                  min={1}
                  max={Math.min(
                    requestItem.item_type === 'equipment'
                      ? requestItem.window_available_qty ?? requestItem.available_qty
                      : requestItem.available_qty,
                    requestItem.effective_max_qty ?? requestItem.max_qty_per_request ?? 999
                  )}
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm focus:border-sky-400 outline-none"
                />
              </div>

              {requestItem.item_type === 'consumable' && selectedLab && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Link to Session (Optional)</label>
                  <select
                    value={consumableSessionId}
                    onChange={(e) => setConsumableSessionId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:border-sky-400 outline-none"
                  >
                    <option value="">No session link</option>
                    {selectedLab.sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.subject} ({s.section})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Activity / Purpose</label>
              <input
                type="text"
                required
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="e.g., Titration experiment / Microscopy activity"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm focus:border-sky-400 outline-none"
              />
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input type="checkbox" checked={isGroup} onChange={(e) => setIsGroup(e.target.checked)} />
                <Users className="w-3.5 h-3.5 text-sky-600" />
                Group Request (Optional — Section &amp; Subject)
              </label>
              {isGroup && (
                <div className="grid grid-cols-2 gap-2.5">
                  <select
                    required={isGroup}
                    value={groupSection}
                    onChange={(e) => setGroupSection(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                  >
                    <option value="">Select Section...</option>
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
                  <input
                    type="text"
                    required={isGroup}
                    value={groupSubject}
                    onChange={(e) => setGroupSubject(e.target.value)}
                    placeholder="Subject (e.g. Physics 101)"
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRequestItem(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-bold"
              >
                {submitting ? 'Submitting...' : 'Confirm Request'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
