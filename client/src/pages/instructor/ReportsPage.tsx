import React, { useEffect, useState } from 'react';
import { FileDown, FileSpreadsheet, FileText, FileBarChart2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { exportToCSV, exportToExcel, exportToPDF } from '../../lib/export';
import { useAuth } from '../../context/AuthContext';

const REPORT_TYPES = [
  { id: 'inventory-summary', label: 'Inventory Summary' },
  { id: 'borrowing-activity', label: 'Borrowing Activity' },
  { id: 'overdue-equipment', label: 'Overdue Equipment' },
  { id: 'equipment-conditions', label: 'Equipment Conditions' },
  { id: 'low-stock', label: 'Low Stock / Reorder' },
  { id: 'expiring-items', label: 'Expiring Items' },
  { id: 'breakage', label: 'Breakage & Damage' },
  { id: 'stock-movement', label: 'Stock Movement' },
];

export const ReportsPage: React.FC = () => {
  const { assignedLabs } = useAuth();
  const [reportType, setReportType] = useState('inventory-summary');
  const [labId, setLabId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [title, setTitle] = useState('Inventory Summary Report');
  const [rows, setRows] = useState<Record<string, any>[]>([]);
  const [loading, setLoading] = useState(true);

  const loadReport = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (labId) qs.set('lab_id', labId);
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      const data = await apiRequest(`/api/reports/${reportType}?${qs.toString()}`);
      setTitle(data.title || reportType);
      setRows(data.rows || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
  }, [reportType, labId]);

  const selectedLabName = labId
    ? assignedLabs.find((l) => String(l.id) === labId)?.name || 'Selected Lab'
    : 'All Assigned Labs';
  const fileBase = `CHMSU_${reportType}_${new Date().toISOString().slice(0, 10)}`;
  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Laboratory Reports &amp; Exports</h1>
          <p className="text-sm text-slate-500 mt-1">
            Generate per-lab operational reports strictly for your assigned laboratories and export to PDF, Excel, or CSV.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            disabled={rows.length === 0}
            onClick={() => exportToPDF(fileBase, title, `Scope: ${selectedLabName}`, rows)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white text-xs font-bold"
          >
            <FileText className="w-4 h-4" /> Export PDF
          </button>
          <button
            disabled={rows.length === 0}
            onClick={() => exportToExcel(fileBase, title, rows)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white text-xs font-bold"
          >
            <FileSpreadsheet className="w-4 h-4" /> Export Excel
          </button>
          <button
            disabled={rows.length === 0}
            onClick={() => exportToCSV(fileBase, rows)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:bg-slate-300 text-white text-xs font-bold"
          >
            <FileDown className="w-4 h-4" /> Export CSV
          </button>
        </div>
      </div>

      {/* Report Type Pills */}
      <div className="flex flex-wrap gap-2">
        {REPORT_TYPES.map((rt) => (
          <button
            key={rt.id}
            onClick={() => setReportType(rt.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
              reportType === rt.id
                ? 'bg-blue-700 text-white border-blue-700 shadow-sm'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-blue-50'
            }`}
          >
            {rt.label}
          </button>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Laboratory</label>
          <select
            value={labId}
            onChange={(e) => setLabId(e.target.value)}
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
        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">From Date</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
          />
        </div>
        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">To Date</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
          />
        </div>
        <button
          onClick={loadReport}
          className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-bold"
        >
          Apply Filters
        </button>
      </div>

      {/* Report Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileBarChart2 className="w-4 h-4 text-blue-700" />
            <h2 className="text-base font-bold text-slate-900">{title}</h2>
          </div>
          <span className="text-xs font-semibold text-slate-500">{rows.length} record(s)</span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Generating report...</div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">No records found for this report and date range.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  {columns.map((c) => (
                    <th key={c} className="text-left px-4 py-3 font-bold whitespace-nowrap">
                      {c.replace(/_/g, ' ')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/60">
                    {columns.map((c) => (
                      <td key={c} className="px-4 py-3 text-slate-700 whitespace-nowrap max-w-xs truncate">
                        {r[c] === null || r[c] === undefined || r[c] === '' ? '—' : String(r[c])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
