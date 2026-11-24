import React from 'react';
import { Printer, X } from 'lucide-react';
import { formatDateTime } from '../lib/api';

interface PrintableReportProps {
  open: boolean;
  onClose: () => void;
  type: 'breakage' | 'repair';
  record: any;
}

export const PrintableDamageReport: React.FC<PrintableReportProps> = ({ open, onClose, type, record }) => {
  if (!open || !record) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full overflow-hidden my-8">
        <div className="flex items-center justify-between px-6 py-4 bg-slate-50 border-b border-slate-200 no-print">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Printable {type === 'breakage' ? 'Damage / Missing Equipment' : 'Equipment Repair'} Report
            </h3>
            <p className="text-xs text-slate-500">
              For submission to the CHMSU Property Office or Department Head
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold shadow-sm"
            >
              <Printer className="w-4 h-4" /> Print / Save as PDF
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-200"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div id="printable-chmsu-report" className="p-8 sm:p-10 text-slate-900 bg-white">
          {/* Header */}
          <div className="text-center border-b-2 border-blue-900 pb-4">
            <div className="text-xs font-semibold uppercase tracking-widest text-slate-600">
              Republic of the Philippines
            </div>
            <div className="text-xl font-extrabold text-blue-950 tracking-tight mt-0.5">
              CARLOS HILADO MEMORIAL STATE UNIVERSITY
            </div>
            <div className="text-xs text-slate-600">
              Laboratory Inventory &amp; Borrowing Management System • Official Incident Documentation
            </div>
            <div className="mt-3 inline-block px-4 py-1 rounded-md bg-blue-50 border border-blue-200 text-sm font-bold text-blue-900 uppercase tracking-wide">
              {type === 'breakage' ? 'Laboratory Equipment Damage / Breakage Report' : 'Laboratory Equipment Repair & Maintenance Report'}
            </div>
          </div>

          {/* Reference Block */}
          <div className="grid grid-cols-2 gap-4 mt-6 text-sm bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div>
              <div className="text-xs text-slate-500 uppercase font-semibold">Report Reference No.</div>
              <div className="font-mono font-bold text-slate-900 text-base">
                {type === 'breakage' ? record.report_code : record.repair_code}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 uppercase font-semibold">Date Prepared</div>
              <div className="font-semibold text-slate-900">
                {formatDateTime(type === 'breakage' ? record.incident_date : record.started_at)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 uppercase font-semibold">Laboratory</div>
              <div className="font-semibold text-slate-900">
                {record.lab_name} ({record.lab_code})
              </div>
              <div className="text-xs text-slate-600">
                {record.building} — Room {record.room}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 uppercase font-semibold">Current Status</div>
              <div className="font-bold text-blue-900">{record.status}</div>
            </div>
          </div>

          {/* Equipment Details */}
          <div className="mt-6">
            <h4 className="text-xs font-bold uppercase tracking-wider text-blue-900 border-b border-slate-200 pb-1.5 mb-3">
              I. Equipment &amp; Incident Particulars
            </h4>
            <table className="w-full text-sm border border-slate-300 border-collapse">
              <tbody>
                <tr className="border-b border-slate-200">
                  <td className="px-3 py-2 bg-slate-50 font-semibold w-1/3 border-r border-slate-200">Equipment Name</td>
                  <td className="px-3 py-2 font-semibold">{record.item_name}</td>
                </tr>
                <tr className="border-b border-slate-200">
                  <td className="px-3 py-2 bg-slate-50 font-semibold border-r border-slate-200">Property / Serial No.</td>
                  <td className="px-3 py-2 font-mono">{record.serial_number || 'N/A'}</td>
                </tr>
                <tr className="border-b border-slate-200">
                  <td className="px-3 py-2 bg-slate-50 font-semibold border-r border-slate-200">Quantity Affected</td>
                  <td className="px-3 py-2">
                    {record.quantity} {record.unit || 'unit(s)'}
                  </td>
                </tr>
                {type === 'breakage' ? (
                  <>
                    <tr className="border-b border-slate-200">
                      <td className="px-3 py-2 bg-slate-50 font-semibold border-r border-slate-200">Condition Classification</td>
                      <td className="px-3 py-2 font-bold text-rose-700">{record.condition}</td>
                    </tr>
                    <tr className="border-b border-slate-200">
                      <td className="px-3 py-2 bg-slate-50 font-semibold border-r border-slate-200">Student Involved</td>
                      <td className="px-3 py-2">
                        {record.student_name
                          ? `${record.student_name} (Student ID: ${record.student_code}) — ${record.program_section || ''}`
                          : 'Not linked to a specific student borrower'}
                      </td>
                    </tr>
                    <tr className="border-b border-slate-200">
                      <td className="px-3 py-2 bg-slate-50 font-semibold border-r border-slate-200">Borrow Request Ref.</td>
                      <td className="px-3 py-2 font-mono">{record.request_code || 'Direct Lab Incident'}</td>
                    </tr>
                  </>
                ) : (
                  <>
                    <tr className="border-b border-slate-200">
                      <td className="px-3 py-2 bg-slate-50 font-semibold border-r border-slate-200">Linked Breakage Ref.</td>
                      <td className="px-3 py-2 font-mono">{record.breakage_code || 'Preventive / Direct Maintenance'}</td>
                    </tr>
                    <tr className="border-b border-slate-200">
                      <td className="px-3 py-2 bg-slate-50 font-semibold border-r border-slate-200">Technician / Service Center</td>
                      <td className="px-3 py-2">{record.vendor_or_technician || 'CHMSU Maintenance / External Vendor'}</td>
                    </tr>
                    <tr className="border-b border-slate-200">
                      <td className="px-3 py-2 bg-slate-50 font-semibold border-r border-slate-200">Date Completed</td>
                      <td className="px-3 py-2">{record.completed_at ? formatDateTime(record.completed_at) : 'In Progress (Item marked Unavailable)'}</td>
                    </tr>
                  </>
                )}
                <tr>
                  <td className="px-3 py-2 bg-slate-50 font-semibold border-r border-slate-200 align-top">
                    {type === 'breakage' ? 'Incident Description / Remarks' : 'Issue & Resolution Notes'}
                  </td>
                  <td className="px-3 py-2 whitespace-pre-wrap">
                    {type === 'breakage' ? record.description : record.issue_description}
                    {record.resolution_notes ? `\n\nResolution: ${record.resolution_notes}` : ''}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Governance Note */}
          <div className="mt-5 p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
            <strong>Administrative Notice:</strong> This report documents the laboratory incident as verified by the assigned
            Lab In-charge. Accountability assessment, replacement valuation, and formal clearance decisions are handled
            outside the system by the CHMSU Property Office and/or Department Head.
          </div>

          {/* Signatories */}
          <div className="grid grid-cols-3 gap-6 mt-12 pt-4 text-center text-xs">
            <div>
              <div className="border-b border-slate-400 pb-1 font-bold text-slate-900">
                {record.recorded_by_name || 'Lab In-charge'}
              </div>
              <div className="text-slate-600 mt-1">Prepared by (Lab In-charge)</div>
              <div className="text-[11px] text-slate-400">{record.recorded_by_emp_id || ''}</div>
            </div>
            <div>
              <div className="border-b border-slate-400 pb-1 font-bold text-slate-900">
                {record.student_name || '______________________'}
              </div>
              <div className="text-slate-600 mt-1">Acknowledged by (Student / Witness)</div>
              <div className="text-[11px] text-slate-400">{record.student_code ? `ID: ${record.student_code}` : ''}</div>
            </div>
            <div>
              <div className="border-b border-slate-400 pb-1 font-bold text-slate-900">______________________</div>
              <div className="text-slate-600 mt-1">Noted by: Dept. Head / Property Office</div>
              <div className="text-[11px] text-slate-400">Signature over Printed Name &amp; Date</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
