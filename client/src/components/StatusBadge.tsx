import React from 'react';

// Strictly non-green super-light sky blue, soft indigo, pastel amber, rose, and slate palette
const BADGE_STYLES: Record<string, string> = {
  // Positive / Active / Available -> Super-Light Sky Blue (NEVER green)
  'In Stock': 'bg-sky-50 text-sky-700 border-sky-200',
  Eligible: 'bg-sky-50 text-sky-700 border-sky-200',
  Approved: 'bg-sky-50 text-sky-700 border-sky-200',
  Returned: 'bg-blue-50 text-blue-600 border-blue-200',
  Issued: 'bg-blue-50 text-blue-600 border-blue-200',
  Completed: 'bg-sky-50 text-sky-700 border-sky-200',
  Resolved: 'bg-sky-50 text-sky-700 border-sky-200',
  Good: 'bg-sky-50 text-sky-700 border-sky-200',
  Valid: 'bg-sky-50 text-sky-700 border-sky-200',
  Cleared: 'bg-sky-50 text-sky-700 border-sky-200',
  Adjusted: 'bg-blue-50 text-blue-600 border-blue-200',
  Primary: 'bg-sky-100/80 text-sky-700 border-sky-200',
  primary: 'bg-sky-100/80 text-sky-700 border-sky-200',
  'Co-in-charge': 'bg-slate-100 text-slate-600 border-slate-200',
  co_in_charge: 'bg-slate-100 text-slate-600 border-slate-200',
  active: 'bg-sky-50 text-sky-700 border-sky-200',

  // In-Progress / Attention / Pending -> Soft Amber & Lavender
  Pending: 'bg-amber-50 text-amber-700 border-amber-200',
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  Released: 'bg-violet-50 text-violet-700 border-violet-200',
  'Low Stock': 'bg-amber-50 text-amber-700 border-amber-200',
  'Expiring Soon': 'bg-amber-50 text-amber-700 border-amber-200',
  'Temporarily Restricted': 'bg-amber-50 text-amber-800 border-amber-200',
  'Needs Repair': 'bg-amber-50 text-amber-700 border-amber-200',
  'Under Repair': 'bg-violet-50 text-violet-700 border-violet-200',
  'In Progress': 'bg-violet-50 text-violet-700 border-violet-200',
  Fair: 'bg-amber-50 text-amber-700 border-amber-200',
  Open: 'bg-amber-50 text-amber-700 border-amber-200',
  Active: 'bg-rose-50 text-rose-700 border-rose-200',

  // Alert / Critical / Unavailable -> Soft Rose
  Overdue: 'bg-rose-50 text-rose-700 border-rose-200',
  'Out of Stock': 'bg-rose-50 text-rose-700 border-rose-200',
  Banned: 'bg-rose-100/80 text-rose-800 border-rose-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  Damaged: 'bg-rose-50 text-rose-700 border-rose-200',
  Missing: 'bg-rose-100/80 text-rose-800 border-rose-200',
  Unavailable: 'bg-rose-50 text-rose-700 border-rose-200',
  Unrepairable: 'bg-rose-100/80 text-rose-800 border-rose-200',
  Expired: 'bg-rose-50 text-rose-700 border-rose-200',

  // Neutral -> Slate / Ice Blue
  Unreleased: 'bg-slate-100 text-slate-600 border-slate-200',
  Cancelled: 'bg-slate-100 text-slate-500 border-slate-200',
  equipment: 'bg-sky-50 text-sky-700 border-sky-200',
  consumable: 'bg-indigo-50 text-indigo-600 border-indigo-200',
};

const LABELS: Record<string, string> = {
  primary: 'Primary In-charge',
  co_in_charge: 'Co-in-charge',
  equipment: 'Equipment',
  consumable: 'Consumable',
};

export const StatusBadge: React.FC<{ status: string; className?: string }> = ({ status, className = '' }) => {
  const style = BADGE_STYLES[status] || 'bg-slate-100 text-slate-600 border-slate-200';
  const label = LABELS[status] || status;
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${style} ${className}`}
    >
      {label}
    </span>
  );
};
