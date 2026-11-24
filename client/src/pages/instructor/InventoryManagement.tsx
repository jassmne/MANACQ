import React, { useEffect, useState } from 'react';
import {
  Plus,
  Search,
  Upload,
  SlidersHorizontal,
  ClipboardCheck,
  Paperclip,
  History,
  Edit3,
  Power,
  Download,
  FileText,
  Trash2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { apiRequest, formatDate, formatDateTime } from '../../lib/api';
import { InventoryItem } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { StatusBadge } from '../../components/StatusBadge';
import { Modal } from '../../components/Modal';

export const InventoryManagement: React.FC = () => {
  const { assignedLabs } = useAuth();
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [labFilter, setLabFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Add / Edit item modal
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [itemForm, setItemForm] = useState({
    lab_id: '',
    item_type: 'equipment' as 'equipment' | 'consumable',
    name: '',
    category: '',
    description: '',
    total_qty: 1,
    unit: 'unit',
    reorder_level: 3,
    max_qty_override: '' as string | number,
    condition: 'Good',
    storage_location: '',
    serial_number: '',
    expiry_date: '',
    lot_number: '',
    safety_note: '',
  });

  // Stock Adjustment modal
  const [adjustItem, setAdjustItem] = useState<InventoryItem | null>(null);
  const [adjustType, setAdjustType] = useState<'Receiving' | 'Disposal' | 'Write-off' | 'Correction'>('Receiving');
  const [adjustQty, setAdjustQty] = useState(1);
  const [adjustReason, setAdjustReason] = useState('');

  // Physical Count & Reconciliation modal
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [reconcileLabId, setReconcileLabId] = useState('');
  const [reconcileCounts, setReconcileCounts] = useState<Record<number, string>>({});
  const [reconcileReason, setReconcileReason] = useState('Monthly physical inventory count');

  // CSV/Excel Import modal
  const [importOpen, setImportOpen] = useState(false);
  const [importLabId, setImportLabId] = useState('');
  const [importFile, setImportFile] = useState<File | null>(null);

  // Item Detail / Attachments / History modal
  const [inspectOpen, setInspectOpen] = useState(false);
  const [inspectData, setInspectData] = useState<any>(null);
  const [attTitle, setAttTitle] = useState('');
  const [attDocType, setAttDocType] = useState('Manual');
  const [attFile, setAttFile] = useState<File | null>(null);

  const flash = (type: 'ok' | 'err', text: string) => setNotice({ type, text });

  const loadInventory = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (labFilter) qs.set('lab_id', labFilter);
      if (typeFilter) qs.set('item_type', typeFilter);
      if (search.trim()) qs.set('search', search.trim());
      if (showInactive) qs.set('include_inactive', 'true');
      const res = await apiRequest(`/api/inventory?${qs.toString()}`);
      setItems(res.items || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInventory();
  }, [labFilter, typeFilter, showInactive]);

  useEffect(() => {
    if (assignedLabs.length > 0) {
      if (!importLabId) setImportLabId(String(assignedLabs[0].id));
      if (!reconcileLabId) setReconcileLabId(String(assignedLabs[0].id));
    }
  }, [assignedLabs]);

  const openAddItem = () => {
    setEditingItem(null);
    setItemForm({
      lab_id: labFilter || (assignedLabs[0] ? String(assignedLabs[0].id) : ''),
      item_type: 'equipment',
      name: '',
      category: '',
      description: '',
      total_qty: 1,
      unit: 'unit',
      reorder_level: 3,
      max_qty_override: '',
      condition: 'Good',
      storage_location: '',
      serial_number: '',
      expiry_date: '',
      lot_number: '',
      safety_note: '',
    });
    setItemModalOpen(true);
  };

  const openEditItem = (item: InventoryItem) => {
    setEditingItem(item);
    setItemForm({
      lab_id: String(item.lab_id),
      item_type: item.item_type,
      name: item.name,
      category: item.category,
      description: item.description || '',
      total_qty: item.total_qty,
      unit: item.unit,
      reorder_level: item.reorder_level,
      max_qty_override: item.max_qty_override ?? '',
      condition: item.condition,
      storage_location: item.storage_location || '',
      serial_number: item.serial_number || '',
      expiry_date: item.expiry_date || '',
      lot_number: item.lot_number || '',
      safety_note: item.safety_note || '',
    });
    setItemModalOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = editingItem
        ? await apiRequest(`/api/inventory/${editingItem.id}`, {
          method: 'PUT',
          body: JSON.stringify(itemForm),
        })
        : await apiRequest('/api/inventory', {
          method: 'POST',
          body: JSON.stringify(itemForm),
        });
      flash('ok', res.message);
      setItemModalOpen(false);
      loadInventory();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Save failed.');
    }
  };

  const handleToggleActive = async (item: InventoryItem) => {
    try {
      const res = await apiRequest(`/api/inventory/${item.id}/toggle-active`, { method: 'PATCH' });
      flash('ok', res.message);
      loadInventory();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustItem) return;
    try {
      const res = await apiRequest(`/api/inventory/${adjustItem.id}/adjust`, {
        method: 'POST',
        body: JSON.stringify({ adjustment_type: adjustType, quantity: Number(adjustQty), reason: adjustReason }),
      });
      flash('ok', res.message);
      setAdjustItem(null);
      setAdjustReason('');
      loadInventory();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Adjustment failed.');
    }
  };

  const handleReconcileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const labItems = items.filter((i) => String(i.lab_id) === reconcileLabId && i.is_active);
    const entries = labItems
      .filter((i) => reconcileCounts[i.id] !== undefined && reconcileCounts[i.id] !== '')
      .map((i) => ({ item_id: i.id, physical_qty: Number(reconcileCounts[i.id]) }));

    try {
      const res = await apiRequest('/api/inventory/reconcile', {
        method: 'POST',
        body: JSON.stringify({ lab_id: Number(reconcileLabId), entries, reason: reconcileReason }),
      });
      flash('ok', res.message);
      setReconcileOpen(false);
      setReconcileCounts({});
      loadInventory();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Reconciliation failed.');
    }
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importFile || !importLabId) return;
    const fd = new FormData();
    fd.append('lab_id', importLabId);
    fd.append('file', importFile);
    try {
      const res = await apiRequest('/api/inventory/import', {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
      flash('ok', res.message);
      setImportOpen(false);
      setImportFile(null);
      loadInventory();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Import failed.');
    }
  };

  const downloadCsvTemplate = () => {
    const csv =
      'name,item_type,category,total_qty,unit,reorder_level,condition,storage_location,serial_number,expiry_date,lot_number,safety_note\n' +
      'Erlenmeyer Flask 250mL,equipment,Glassware,25,pcs,5,Good,Shelf B-1,CHMSU-GLS-001,,,\n' +
      'Sodium Chloride AR Grade,consumable,Chemical Reagents,500,g,100,Good,Cabinet C-2,,2027-06-30,LOT-NACL-26,Store dry\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'CHMSU_Inventory_Import_Template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const openInspect = async (item: InventoryItem) => {
    setInspectOpen(true);
    setInspectData(null);
    const data = await apiRequest(`/api/inventory/${item.id}`);
    setInspectData(data);
  };

  const handleUploadAttachment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectData?.item || !attFile) return;
    const fd = new FormData();
    fd.append('title', attTitle || attFile.name);
    fd.append('doc_type', attDocType);
    fd.append('file', attFile);
    try {
      await apiRequest(`/api/inventory/${inspectData.item.id}/attachments`, {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
      setAttTitle('');
      setAttFile(null);
      await openInspect(inspectData.item);
      loadInventory();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Attachment upload failed.');
    }
  };

  const handleDeleteAttachment = async (attId: number) => {
    if (!inspectData?.item) return;
    await apiRequest(`/api/inventory/${inspectData.item.id}/attachments/${attId}`, { method: 'DELETE' });
    await openInspect(inspectData.item);
    loadInventory();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Laboratory Inventory</h1>
          <p className="text-sm text-slate-500 mt-1">
            Manage equipment &amp; consumables, CSV/Excel imports, stock adjustments, physical counts, manuals, and history.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setImportOpen(true)}
            disabled={assignedLabs.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold"
          >
            <Upload className="w-4 h-4 text-blue-700" /> Import CSV/Excel
          </button>
          <button
            onClick={() => setReconcileOpen(true)}
            disabled={assignedLabs.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold"
          >
            <ClipboardCheck className="w-4 h-4 text-indigo-700" /> Physical Count
          </button>
          <button
            onClick={openAddItem}
            disabled={assignedLabs.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold shadow-sm"
          >
            <Plus className="w-4 h-4" /> Add Item
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`p-3.5 rounded-xl text-xs font-semibold flex items-center gap-2 ${notice.type === 'ok'
              ? 'bg-blue-50 text-blue-900 border border-blue-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
            }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          {notice.text}
        </div>
      )}

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col md:flex-row gap-3 items-center">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadInventory()}
            placeholder="Search by item name, serial, category..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm focus:border-blue-600 outline-none"
          />
        </div>
        <select
          value={labFilter}
          onChange={(e) => setLabFilter(e.target.value)}
          className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white w-full md:w-auto"
        >
          <option value="">All Assigned Labs</option>
          {assignedLabs.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white w-full md:w-auto"
        >
          <option value="">All Types</option>
          <option value="equipment">Equipment</option>
          <option value="consumable">Consumables</option>
        </select>
        <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 whitespace-nowrap cursor-pointer">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          Show Inactive
        </label>
        <button
          onClick={loadInventory}
          className="px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold w-full md:w-auto"
        >
          Filter
        </button>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading inventory...</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">No inventory items found in your assigned labs.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="text-left px-5 py-3.5 font-bold">Item &amp; Lab</th>
                  <th className="text-left px-4 py-3.5 font-bold">Type / Category</th>
                  <th className="text-left px-4 py-3.5 font-bold">Stock / Reorder</th>
                  <th className="text-left px-4 py-3.5 font-bold">Condition / Expiry</th>
                  <th className="text-right px-5 py-3.5 font-bold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => (
                  <tr key={item.id} className={!item.is_active ? 'bg-slate-50/70 opacity-65' : 'hover:bg-slate-50/60'}>
                    <td className="px-5 py-4">
                      <div className="font-bold text-slate-900 flex items-center gap-2">
                        {item.name}
                        {!item.is_active && (
                          <span className="text-[10px] px-2 py-0.5 rounded bg-slate-200 text-slate-600 uppercase">Inactive</span>
                        )}
                      </div>
                      <div className="text-xs text-blue-700 font-semibold mt-0.5">{item.lab_name}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {item.storage_location && `Loc: ${item.storage_location}`}
                        {item.serial_number && ` • SN: ${item.serial_number}`}
                        {item.lot_number && ` • Lot: ${item.lot_number}`}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <StatusBadge status={item.item_type} />
                      <div className="text-xs text-slate-600 mt-1">{item.category}</div>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">
                          {item.available_qty} / {item.total_qty} {item.unit}
                        </span>
                        <StatusBadge status={item.stock_status} />
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Reorder: {item.reorder_level} {item.unit} • Max/Req:{' '}
                        <strong className="text-slate-700">
                          {item.effective_max_qty ?? item.max_qty_per_request} {item.unit}
                        </strong>
                        {item.max_qty_override ? ' (custom)' : ' (lab default)'}
                        {item.unavailable_qty > 0 && (
                          <span className="text-rose-700 font-semibold"> • {item.unavailable_qty} under repair</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-4 space-y-1">
                      {item.item_type === 'equipment' ? (
                        <StatusBadge status={item.condition} />
                      ) : item.expiry_date ? (
                        <div className="space-y-1">
                          <StatusBadge status={item.expiry_status || 'Valid'} />
                          <div className="text-[11px] text-slate-500">Exp: {formatDate(item.expiry_date)}</div>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">No expiry</span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => openInspect(item)}
                          title="History, Maintenance & Attachments"
                          className="p-2 rounded-lg border border-slate-200 hover:bg-blue-50 text-slate-600 hover:text-blue-700"
                        >
                          <History className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => {
                            setAdjustItem(item);
                            setAdjustType('Receiving');
                            setAdjustQty(1);
                            setAdjustReason('');
                          }}
                          title="Stock Adjustment"
                          className="p-2 rounded-lg border border-slate-200 hover:bg-indigo-50 text-slate-600 hover:text-indigo-700"
                        >
                          <SlidersHorizontal className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => openEditItem(item)}
                          title="Edit Item"
                          className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleToggleActive(item)}
                          title={item.is_active ? 'Deactivate Item' : 'Reactivate Item'}
                          className="p-2 rounded-lg border border-slate-200 hover:bg-rose-50 text-slate-600 hover:text-rose-700"
                        >
                          <Power className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Item Modal */}
      <Modal
        open={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        title={editingItem ? 'Edit Inventory Item' : 'Add Laboratory Item'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveItem} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Laboratory</label>
              <select
                required
                disabled={Boolean(editingItem)}
                value={itemForm.lab_id}
                onChange={(e) => setItemForm({ ...itemForm, lab_id: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {assignedLabs.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Item Type</label>
              <select
                disabled={Boolean(editingItem)}
                value={itemForm.item_type}
                onChange={(e) =>
                  setItemForm({
                    ...itemForm,
                    item_type: e.target.value as 'equipment' | 'consumable',
                    unit: e.target.value === 'consumable' ? 'mL' : 'unit',
                  })
                }
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                <option value="equipment">Equipment (Borrowable)</option>
                <option value="consumable">Consumable (Non-returnable)</option>
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Item Name</label>
              <input
                required
                value={itemForm.name}
                onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                placeholder="e.g., Digital Multimeter"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Category</label>
              <input
                required
                value={itemForm.category}
                onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })}
                placeholder="e.g., Optical Instruments / Chemical Reagents"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {!editingItem && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Initial Quantity</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  required
                  value={itemForm.total_qty}
                  onChange={(e) => setItemForm({ ...itemForm, total_qty: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Unit</label>
              <input
                required
                value={itemForm.unit}
                onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })}
                placeholder="unit / mL / kg"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Reorder Level</label>
              <input
                type="number"
                min={0}
                value={itemForm.reorder_level}
                onChange={(e) => setItemForm({ ...itemForm, reorder_level: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Max Qty / Req (Override)</label>
              <input
                type="number"
                min={1}
                step="any"
                placeholder="Lab default"
                value={itemForm.max_qty_override}
                onChange={(e) => setItemForm({ ...itemForm, max_qty_override: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>

          {itemForm.item_type === 'equipment' ? (
            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Condition</label>
                <select
                  value={itemForm.condition}
                  onChange={(e) => setItemForm({ ...itemForm, condition: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  <option value="Good">Good</option>
                  <option value="Fair">Fair</option>
                  <option value="Needs Repair">Needs Repair</option>
                  <option value="Damaged">Damaged</option>
                  <option value="Unavailable">Unavailable</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Property / Serial No.</label>
                <input
                  value={itemForm.serial_number}
                  onChange={(e) => setItemForm({ ...itemForm, serial_number: e.target.value })}
                  placeholder="CHMSU-LAB-001"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Storage Location</label>
                <input
                  value={itemForm.storage_location}
                  onChange={(e) => setItemForm({ ...itemForm, storage_location: e.target.value })}
                  placeholder="Cabinet A-01"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Expiry Date</label>
                  <input
                    type="date"
                    value={itemForm.expiry_date}
                    onChange={(e) => setItemForm({ ...itemForm, expiry_date: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Lot Number</label>
                  <input
                    value={itemForm.lot_number}
                    onChange={(e) => setItemForm({ ...itemForm, lot_number: e.target.value })}
                    placeholder="LOT-2026-01"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Storage Location</label>
                  <input
                    value={itemForm.storage_location}
                    onChange={(e) => setItemForm({ ...itemForm, storage_location: e.target.value })}
                    placeholder="Acid Cabinet C-01"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Safety Note / Handling Precaution</label>
                <input
                  value={itemForm.safety_note}
                  onChange={(e) => setItemForm({ ...itemForm, safety_note: e.target.value })}
                  placeholder="e.g., Wear gloves and goggles; use inside fume hood"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Description</label>
            <textarea
              rows={2}
              value={itemForm.description}
              onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setItemModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-bold">
              {editingItem ? 'Save Changes' : 'Add to Inventory'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Stock Adjustment Modal */}
      <Modal
        open={Boolean(adjustItem)}
        onClose={() => setAdjustItem(null)}
        title="Stock Adjustment"
        subtitle={adjustItem ? `${adjustItem.name} (Current Available: ${adjustItem.available_qty} ${adjustItem.unit})` : ''}
      >
        <form onSubmit={handleAdjustStock} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Adjustment Type</label>
              <select
                value={adjustType}
                onChange={(e) => setAdjustType(e.target.value as any)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                <option value="Receiving">Receiving (+ Add Stock)</option>
                <option value="Disposal">Disposal (- Expired/Used)</option>
                <option value="Write-off">Write-off (- Lost/Condemned)</option>
                <option value="Correction">Correction (- Variance)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Quantity ({adjustItem?.unit})</label>
              <input
                type="number"
                min={0.01}
                step="any"
                required
                value={adjustQty}
                onChange={(e) => setAdjustQty(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Mandatory Reason / Reference</label>
            <textarea
              rows={2}
              required
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              placeholder="e.g., PO-2026-112 delivery received / Expired reagent safely neutralized"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAdjustItem(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-bold">
              Apply Adjustment
            </button>
          </div>
        </form>
      </Modal>

      {/* Physical Count & Reconciliation Modal */}
      <Modal
        open={reconcileOpen}
        onClose={() => setReconcileOpen(false)}
        title="Physical Count &amp; Stock Reconciliation"
        subtitle="Enter actual physical counts to automatically compute variances and reconcile inventory."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleReconcileSubmit} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Laboratory</label>
              <select
                value={reconcileLabId}
                onChange={(e) => setReconcileLabId(e.target.value)}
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
              <label className="block text-xs font-bold text-slate-700 mb-1">Reconciliation Reason</label>
              <input
                required
                value={reconcileReason}
                onChange={(e) => setReconcileReason(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden max-h-72 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="text-left px-3 py-2 font-bold">Item</th>
                  <th className="text-left px-3 py-2 font-bold">System Avail.</th>
                  <th className="text-left px-3 py-2 font-bold">Physical Count</th>
                  <th className="text-left px-3 py-2 font-bold">Variance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items
                  .filter((i) => String(i.lab_id) === reconcileLabId && i.is_active)
                  .map((i) => {
                    const val = reconcileCounts[i.id];
                    const variance = val !== undefined && val !== '' ? Number(val) - i.available_qty : null;
                    return (
                      <tr key={i.id}>
                        <td className="px-3 py-2 font-semibold text-slate-800">{i.name}</td>
                        <td className="px-3 py-2">
                          {i.available_qty} {i.unit}
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            placeholder={String(i.available_qty)}
                            value={val ?? ''}
                            onChange={(e) => setReconcileCounts({ ...reconcileCounts, [i.id]: e.target.value })}
                            className="w-24 px-2 py-1 rounded-lg border border-slate-200"
                          />
                        </td>
                        <td className="px-3 py-2 font-bold">
                          {variance === null ? (
                            <span className="text-slate-400">—</span>
                          ) : variance === 0 ? (
                            <span className="text-blue-700">Match</span>
                          ) : (
                            <span className={variance > 0 ? 'text-indigo-700' : 'text-rose-700'}>
                              {variance > 0 ? `+${variance}` : variance}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReconcileOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-bold">
              Reconcile Inventory
            </button>
          </div>
        </form>
      </Modal>

      {/* CSV / Excel Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import Inventory via CSV or Excel (.xlsx)"
        subtitle="Bulk add equipment and consumables to one of your assigned laboratories."
      >
        <form onSubmit={handleImportSubmit} className="space-y-4">
          <button
            type="button"
            onClick={downloadCsvTemplate}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-700 hover:underline"
          >
            <Download className="w-3.5 h-3.5" /> Download Sample CSV Template
          </button>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Target Laboratory</label>
            <select
              required
              value={importLabId}
              onChange={(e) => setImportLabId(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white"
            >
              {assignedLabs.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Select CSV or Excel File</label>
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              required
              onChange={(e) => setImportFile(e.target.files?.[0] || null)}
              className="w-full text-xs file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-blue-50 file:text-blue-800 file:font-bold"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setImportOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-bold">
              Upload &amp; Import
            </button>
          </div>
        </form>
      </Modal>

      {/* Item History, Maintenance Log & Attachments Modal */}
      <Modal
        open={inspectOpen}
        onClose={() => setInspectOpen(false)}
        title={inspectData?.item?.name || 'Item Records'}
        subtitle="Attachments (Manuals / SDS), Stock Movement History, and Maintenance Log"
        maxWidth="max-w-3xl"
      >
        {!inspectData ? (
          <div className="py-8 text-center text-sm text-slate-500">Loading item history...</div>
        ) : (
          <div className="space-y-6">
            {/* Attachments Upload + List */}
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-2">
                <Paperclip className="w-3.5 h-3.5" /> Attachments (Manuals &amp; Safety Data Sheets)
              </h4>
              <form onSubmit={handleUploadAttachment} className="flex flex-wrap gap-2 mb-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <input
                  type="text"
                  placeholder="Document title (e.g., HCl Safety Data Sheet)"
                  value={attTitle}
                  onChange={(e) => setAttTitle(e.target.value)}
                  className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                />
                <select
                  value={attDocType}
                  onChange={(e) => setAttDocType(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                >
                  <option value="Manual">Manual</option>
                  <option value="Safety Data Sheet">Safety Data Sheet</option>
                  <option value="Calibration">Calibration Cert</option>
                  <option value="Other">Other</option>
                </select>
                <input
                  type="file"
                  required
                  onChange={(e) => setAttFile(e.target.files?.[0] || null)}
                  className="text-xs max-w-[180px]"
                />
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-bold">
                  Upload
                </button>
              </form>
              {inspectData.attachments?.length === 0 ? (
                <p className="text-xs text-slate-400">No attachments uploaded for this item yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {inspectData.attachments.map((a: any) => (
                    <div key={a.id} className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 text-xs">
                      <a href={a.file_path} target="_blank" rel="noreferrer" className="flex items-center gap-2 font-bold text-blue-800 hover:underline">
                        <FileText className="w-4 h-4" /> {a.title} ({a.doc_type})
                      </a>
                      <button onClick={() => handleDeleteAttachment(a.id)} className="text-rose-600 hover:text-rose-800 p-1">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Maintenance / Repair Log */}
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Maintenance &amp; Repair Log</h4>
              {inspectData.repairs?.length === 0 ? (
                <p className="text-xs text-slate-400">No repair history recorded.</p>
              ) : (
                <div className="space-y-2">
                  {inspectData.repairs.map((r: any) => (
                    <div key={r.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-blue-800">{r.repair_code}</span>
                        <StatusBadge status={r.status} />
                      </div>
                      <p className="text-slate-800 mt-1">{r.issue_description}</p>
                      <div className="text-slate-500 mt-1">
                        Started: {formatDateTime(r.started_at)} {r.completed_at ? `• Completed: ${formatDateTime(r.completed_at)}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Stock Movement History */}
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Stock Movement History</h4>
              <div className="border border-slate-200 rounded-xl overflow-hidden max-h-56 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-3 py-2">Date</th>
                      <th className="text-left px-3 py-2">Type</th>
                      <th className="text-left px-3 py-2">Change</th>
                      <th className="text-left px-3 py-2">Reason</th>
                      <th className="text-left px-3 py-2">By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(inspectData.movements || []).map((m: any) => (
                      <tr key={m.id}>
                        <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{formatDateTime(m.created_at)}</td>
                        <td className="px-3 py-2 font-bold text-slate-800">{m.movement_type}</td>
                        <td className="px-3 py-2 font-mono font-bold">
                          {m.qty_change > 0 ? `+${m.qty_change}` : m.qty_change} ({m.previous_qty}→{m.new_qty})
                        </td>
                        <td className="px-3 py-2 text-slate-600">{m.reason}</td>
                        <td className="px-3 py-2 text-slate-500">{m.performed_by_name || 'System'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
