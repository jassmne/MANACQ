import React, { useEffect, useState } from 'react';
import {
  RotateCcw,
  AlertOctagon,
  Wrench,
  Printer,
  Plus,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { apiRequest, formatDateTime } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { StatusBadge } from '../../components/StatusBadge';
import { Modal } from '../../components/Modal';
import { PrintableDamageReport } from '../../components/PrintableDamageReport';

export const ReturnsBreakage: React.FC = () => {
  const { assignedLabs } = useAuth();
  const [tab, setTab] = useState<'returns' | 'breakage' | 'repairs'>('returns');
  const [labFilter, setLabFilter] = useState('');
  const [activeBorrows, setActiveBorrows] = useState<any[]>([]);
  const [breakages, setBreakages] = useState<any[]>([]);
  const [repairs, setRepairs] = useState<any[]>([]);
  const [labItems, setLabItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Process Return Modal
  const [returnTarget, setReturnTarget] = useState<any>(null);
  const [qtyReturned, setQtyReturned] = useState(1);
  const [condition, setCondition] = useState<'Good' | 'Damaged' | 'Missing'>('Good');
  const [remarks, setRemarks] = useState('');

  // Manual Breakage Modal
  const [brkModalOpen, setBrkModalOpen] = useState(false);
  const [brkForm, setBrkForm] = useState({
    lab_id: '',
    item_id: '',
    student_id_code: '',
    quantity: 1,
    condition: 'Damaged',
    description: '',
  });

  // Start Repair Modal
  const [repairModalOpen, setRepairModalOpen] = useState(false);
  const [repairForm, setRepairForm] = useState({
    lab_id: '',
    item_id: '',
    breakage_id: '',
    quantity: 1,
    issue_description: '',
    vendor_or_technician: '',
  });

  // Complete Repair Modal
  const [completeTarget, setCompleteTarget] = useState<any>(null);
  const [completeOutcome, setCompleteOutcome] = useState<'Completed' | 'Unrepairable'>('Completed');
  const [resolutionNotes, setResolutionNotes] = useState('');

  // Printable Report Modal
  const [printState, setPrintState] = useState<{ open: boolean; type: 'breakage' | 'repair'; record: any }>({
    open: false,
    type: 'breakage',
    record: null,
  });

  const flash = (type: 'ok' | 'err', text: string) => setNotice({ type, text });

  const loadAll = async () => {
    setLoading(true);
    try {
      const qs = labFilter ? `?lab_id=${labFilter}` : '';
      const [retRes, brkRes, repRes, invRes] = await Promise.all([
        apiRequest(`/api/returns/active${qs}`),
        apiRequest(`/api/returns/breakage${qs}`),
        apiRequest(`/api/returns/repairs${qs}`),
        apiRequest('/api/inventory?item_type=equipment'),
      ]);
      setActiveBorrows(retRes.active_borrows || []);
      setBreakages(brkRes.records || []);
      setRepairs(repRes.repairs || []);
      setLabItems(invRes.items || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [labFilter]);

  const handleProcessReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnTarget) return;
    try {
      const res = await apiRequest('/api/returns/process', {
        method: 'POST',
        body: JSON.stringify({
          request_id: returnTarget.id,
          qty_returned: Number(qtyReturned),
          condition_on_return: condition,
          remarks,
        }),
      });
      flash('ok', res.message);
      setReturnTarget(null);
      setRemarks('');
      loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Return processing failed.');
    }
  };

  const handleLogBreakage = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/api/returns/breakage', {
        method: 'POST',
        body: JSON.stringify(brkForm),
      });
      flash('ok', res.message);
      setBrkModalOpen(false);
      loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to log breakage.');
    }
  };

  const openStartRepair = (prefill?: any) => {
    const defaultLabId = prefill ? String(prefill.lab_id) : assignedLabs[0] ? String(assignedLabs[0].id) : '';
    setRepairForm({
      lab_id: defaultLabId,
      item_id: prefill ? String(prefill.item_id) : '',
      breakage_id: prefill ? String(prefill.id) : '',
      quantity: prefill ? Number(prefill.quantity) : 1,
      issue_description: prefill ? prefill.description : '',
      vendor_or_technician: '',
    });
    setRepairModalOpen(true);
  };

  const handleStartRepair = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/api/returns/repairs', {
        method: 'POST',
        body: JSON.stringify({
          ...repairForm,
          breakage_id: repairForm.breakage_id ? Number(repairForm.breakage_id) : null,
        }),
      });
      flash('ok', res.message);
      setRepairModalOpen(false);
      loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to start repair.');
    }
  };

  const handleCompleteRepair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completeTarget) return;
    try {
      const res = await apiRequest(`/api/returns/repairs/${completeTarget.id}/complete`, {
        method: 'POST',
        body: JSON.stringify({ outcome: completeOutcome, resolution_notes: resolutionNotes }),
      });
      flash('ok', res.message);
      setCompleteTarget(null);
      setResolutionNotes('');
      loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to close repair.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Returns, Breakage &amp; Maintenance</h1>
          <p className="text-sm text-slate-500 mt-1">
            Process full or partial returns, log damage/missing incidents, mark items Unavailable during repair, and print reports.
          </p>
        </div>
        <select
          value={labFilter}
          onChange={(e) => setLabFilter(e.target.value)}
          className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white"
        >
          <option value="">All Assigned Labs</option>
          {assignedLabs.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </div>

      {notice && (
        <div
          className={`p-3.5 rounded-xl text-xs font-semibold flex items-center gap-2 ${
            notice.type === 'ok'
              ? 'bg-blue-50 text-blue-900 border border-blue-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          {notice.text}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex p-1 rounded-xl bg-white border border-slate-200 gap-1">
          <button
            onClick={() => setTab('returns')}
            className={`px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition ${
              tab === 'returns' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" /> Awaiting Return ({activeBorrows.length})
          </button>
          <button
            onClick={() => setTab('breakage')}
            className={`px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition ${
              tab === 'breakage' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <AlertOctagon className="w-3.5 h-3.5" /> Breakage / Damage ({breakages.length})
          </button>
          <button
            onClick={() => setTab('repairs')}
            className={`px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition ${
              tab === 'repairs' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Wrench className="w-3.5 h-3.5" /> Repairs ({repairs.length})
          </button>
        </div>

        <div className="flex gap-2">
          {tab === 'breakage' && (
            <button
              onClick={() => {
                setBrkForm({
                  lab_id: assignedLabs[0] ? String(assignedLabs[0].id) : '',
                  item_id: '',
                  student_id_code: '',
                  quantity: 1,
                  condition: 'Damaged',
                  description: '',
                });
                setBrkModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
            >
              <Plus className="w-4 h-4" /> Log Damage / Breakage
            </button>
          )}
          {tab === 'repairs' && (
            <button
              onClick={() => openStartRepair()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold"
            >
              <Plus className="w-4 h-4" /> New Repair Record
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: Active Equipment Awaiting Return */}
      {tab === 'returns' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading active borrowed equipment...</div>
          ) : activeBorrows.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">All borrowed equipment has been returned.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="text-left px-5 py-3.5">Ref / Equipment</th>
                    <th className="text-left px-4 py-3.5">Student</th>
                    <th className="text-left px-4 py-3.5">Remaining Qty</th>
                    <th className="text-left px-4 py-3.5">Deadline</th>
                    <th className="text-left px-4 py-3.5">Status</th>
                    <th className="text-right px-5 py-3.5">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeBorrows.map((b) => {
                    const remaining = Number(b.quantity) - Number(b.returned_qty || 0);
                    return (
                      <tr key={b.id} className="hover:bg-slate-50/60">
                        <td className="px-5 py-4">
                          <div className="font-mono text-xs font-bold text-blue-800">{b.request_code}</div>
                          <div className="font-bold text-slate-900">{b.item_name}</div>
                          <div className="text-xs text-slate-500">{b.lab_name}</div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="font-semibold text-slate-900">{b.student_name}</div>
                          <div className="text-xs font-mono text-blue-800">{b.student_code}</div>
                        </td>
                        <td className="px-4 py-4 font-bold text-slate-800">
                          {remaining} / {b.quantity} {b.item_unit}
                        </td>
                        <td className="px-4 py-4 text-xs">{formatDateTime(b.return_deadline_at)}</td>
                        <td className="px-4 py-4">
                          <StatusBadge status={b.status} />
                        </td>
                        <td className="px-5 py-4 text-right">
                          <button
                            onClick={() => {
                              setReturnTarget(b);
                              setQtyReturned(remaining);
                              setCondition('Good');
                              setRemarks('');
                            }}
                            className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold"
                          >
                            Process Return
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Breakage / Damage Records */}
      {tab === 'breakage' && (
        <div className="space-y-3">
          {breakages.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
              No breakage or missing equipment records in your assigned labs.
            </div>
          ) : (
            breakages.map((b) => (
              <div key={b.id} className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col lg:flex-row justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-extrabold text-rose-800 bg-rose-50 px-2.5 py-0.5 rounded border border-rose-200">
                      {b.report_code}
                    </span>
                    <StatusBadge status={b.condition} />
                    <StatusBadge status={b.status} />
                    <span className="text-xs font-semibold text-slate-500">{b.lab_name}</span>
                  </div>
                  <div className="text-base font-bold text-slate-900">
                    {b.item_name} × {b.quantity} {b.unit}
                  </div>
                  <div className="text-xs text-slate-600">
                    <strong>Involved Student:</strong>{' '}
                    {b.student_name ? `${b.student_name} (${b.student_code})` : 'N/A'} •{' '}
                    <strong>Recorded:</strong> {formatDateTime(b.incident_date)} by {b.recorded_by_name}
                  </div>
                  <p className="text-xs text-slate-700 pt-1">{b.description}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {b.status === 'Open' && b.condition === 'Damaged' && (
                    <button
                      onClick={() => openStartRepair(b)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold"
                    >
                      <Wrench className="w-3.5 h-3.5" /> Send to Repair
                    </button>
                  )}
                  <button
                    onClick={() => setPrintState({ open: true, type: 'breakage', record: b })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold"
                  >
                    <Printer className="w-3.5 h-3.5" /> Printable Report
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: Repair Records */}
      {tab === 'repairs' && (
        <div className="space-y-3">
          {repairs.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
              No repair records logged.
            </div>
          ) : (
            repairs.map((r) => (
              <div key={r.id} className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col lg:flex-row justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-extrabold text-indigo-800 bg-indigo-50 px-2.5 py-0.5 rounded border border-indigo-200">
                      {r.repair_code}
                    </span>
                    <StatusBadge status={r.status} />
                    {r.status === 'In Progress' && <StatusBadge status="Unavailable" />}
                    <span className="text-xs text-slate-500 font-semibold">{r.lab_name}</span>
                  </div>
                  <div className="text-base font-bold text-slate-900">
                    {r.item_name} × {r.quantity} {r.unit}
                  </div>
                  <p className="text-xs text-slate-700">{r.issue_description}</p>
                  <div className="text-xs text-slate-500">
                    Technician: <strong>{r.vendor_or_technician || 'Lab Maintenance'}</strong> • Started:{' '}
                    {formatDateTime(r.started_at)}
                    {r.completed_at && ` • Closed: ${formatDateTime(r.completed_at)}`}
                  </div>
                  {r.resolution_notes && (
                    <div className="text-xs text-blue-800 font-medium">Resolution: {r.resolution_notes}</div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {r.status === 'In Progress' && (
                    <button
                      onClick={() => {
                        setCompleteTarget(r);
                        setCompleteOutcome('Completed');
                        setResolutionNotes('');
                      }}
                      className="px-3.5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold"
                    >
                      Complete / Close Repair
                    </button>
                  )}
                  <button
                    onClick={() => setPrintState({ open: true, type: 'repair', record: r })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold"
                  >
                    <Printer className="w-3.5 h-3.5" /> Printable Report
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Process Return Modal */}
      <Modal
        open={Boolean(returnTarget)}
        onClose={() => setReturnTarget(null)}
        title="Process Equipment Return"
        subtitle={returnTarget ? `${returnTarget.request_code} • ${returnTarget.item_name}` : ''}
      >
        {returnTarget && (
          <form onSubmit={handleProcessReturn} className="space-y-4">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              Student: <strong>{returnTarget.student_name}</strong> ({returnTarget.student_code}) • Unreturned Qty:{' '}
              <strong>
                {Number(returnTarget.quantity) - Number(returnTarget.returned_qty || 0)} {returnTarget.item_unit}
              </strong>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Qty Returned Now (Supports Partial)
                </label>
                <input
                  type="number"
                  min={1}
                  max={Number(returnTarget.quantity) - Number(returnTarget.returned_qty || 0)}
                  required
                  value={qtyReturned}
                  onChange={(e) => setQtyReturned(Number(e.target.value))}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Condition on Return</label>
                <select
                  value={condition}
                  onChange={(e) => setCondition(e.target.value as any)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  <option value="Good">Good (Restore to Available)</option>
                  <option value="Damaged">Damaged (File Breakage Record)</option>
                  <option value="Missing">Missing (File Missing Record)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Inspection Remarks {condition !== 'Good' && '(Required for Damage/Missing)'}
              </label>
              <textarea
                rows={3}
                required={condition !== 'Good'}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Describe equipment condition or specific damage..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReturnTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
                Cancel
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-bold">
                Record Return
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Manual Breakage Modal */}
      <Modal open={brkModalOpen} onClose={() => setBrkModalOpen(false)} title="Log Equipment Breakage / Damage">
        <form onSubmit={handleLogBreakage} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Laboratory</label>
              <select
                required
                value={brkForm.lab_id}
                onChange={(e) => setBrkForm({ ...brkForm, lab_id: e.target.value, item_id: '' })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {assignedLabs.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Equipment</label>
              <select
                required
                value={brkForm.item_id}
                onChange={(e) => setBrkForm({ ...brkForm, item_id: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                <option value="">Select equipment...</option>
                {labItems
                  .filter((i) => String(i.lab_id) === brkForm.lab_id)
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Condition</label>
              <select
                value={brkForm.condition}
                onChange={(e) => setBrkForm({ ...brkForm, condition: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                <option value="Damaged">Damaged</option>
                <option value="Missing">Missing</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Quantity</label>
              <input
                type="number"
                min={1}
                required
                value={brkForm.quantity}
                onChange={(e) => setBrkForm({ ...brkForm, quantity: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Student ID (Optional)</label>
              <input
                value={brkForm.student_id_code}
                onChange={(e) => setBrkForm({ ...brkForm, student_id_code: e.target.value })}
                placeholder="20240321"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Incident Description</label>
            <textarea
              rows={3}
              required
              value={brkForm.description}
              onChange={(e) => setBrkForm({ ...brkForm, description: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setBrkModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-rose-600 text-white text-sm font-bold">
              Log Breakage Record
            </button>
          </div>
        </form>
      </Modal>

      {/* Start Repair Modal */}
      <Modal
        open={repairModalOpen}
        onClose={() => setRepairModalOpen(false)}
        title="Start Repair Record"
        subtitle="Marks affected unit(s) as Unavailable while under maintenance."
      >
        <form onSubmit={handleStartRepair} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Laboratory</label>
              <select
                required
                value={repairForm.lab_id}
                onChange={(e) => setRepairForm({ ...repairForm, lab_id: e.target.value, item_id: '' })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {assignedLabs.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Equipment</label>
              <select
                required
                value={repairForm.item_id}
                onChange={(e) => setRepairForm({ ...repairForm, item_id: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                <option value="">Select equipment...</option>
                {labItems
                  .filter((i) => String(i.lab_id) === repairForm.lab_id)
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Quantity for Repair</label>
              <input
                type="number"
                min={1}
                required
                value={repairForm.quantity}
                onChange={(e) => setRepairForm({ ...repairForm, quantity: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Technician / Vendor</label>
              <input
                value={repairForm.vendor_or_technician}
                onChange={(e) => setRepairForm({ ...repairForm, vendor_or_technician: e.target.value })}
                placeholder="CHMSU Maintenance / Vendor"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Issue Description</label>
            <textarea
              rows={3}
              required
              value={repairForm.issue_description}
              onChange={(e) => setRepairForm({ ...repairForm, issue_description: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRepairModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-indigo-700 text-white text-sm font-bold">
              Mark Unavailable &amp; Start Repair
            </button>
          </div>
        </form>
      </Modal>

      {/* Complete Repair Modal */}
      <Modal
        open={Boolean(completeTarget)}
        onClose={() => setCompleteTarget(null)}
        title="Close Repair Record"
        subtitle={`${completeTarget?.repair_code} • ${completeTarget?.item_name}`}
      >
        <form onSubmit={handleCompleteRepair} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Repair Outcome</label>
            <select
              value={completeOutcome}
              onChange={(e) => setCompleteOutcome(e.target.value as any)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white"
            >
              <option value="Completed">Completed — Restore to Good &amp; Available</option>
              <option value="Unrepairable">Unrepairable — Condemn / Write-off</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Resolution Notes</label>
            <textarea
              rows={3}
              required
              value={resolutionNotes}
              onChange={(e) => setResolutionNotes(e.target.value)}
              placeholder="e.g., Objective lens replaced and tested within calibration specs."
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCompleteTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-blue-700 text-white text-sm font-bold">
              Save Outcome
            </button>
          </div>
        </form>
      </Modal>

      {/* Printable Formal CHMSU Damage / Repair Report */}
      <PrintableDamageReport
        open={printState.open}
        onClose={() => setPrintState({ ...printState, open: false })}
        type={printState.type}
        record={printState.record}
      />
    </div>
  );
};
