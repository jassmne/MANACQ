export type UserRole = 'student' | 'instructor';

export interface User {
  id: number;
  role: UserRole;
  full_name: string;
  email: string;
  student_id: string | null;
  employee_id: string | null;
  program_section: string | null;
  department: string | null;
  is_verified: boolean;
  warning_count: number;
  eligibility_status: 'Eligible' | 'Temporarily Restricted' | 'Banned';
  restricted_until: string | null;
  created_at: string;
}

export interface LabMember {
  id: number;
  instructor_id: number;
  role: 'primary' | 'co_in_charge';
  status: 'active' | 'pending' | 'rejected';
  full_name: string;
  email: string;
  employee_id: string;
  department?: string;
  request_note?: string;
  created_at?: string;
}

export interface LabSession {
  id: number;
  lab_id: number;
  subject: string;
  section: string;
  day_of_week: string;
  start_time: string;
  end_time: string;
  instructor_id: number | null;
  instructor_name?: string;
  is_active: number;
}

export interface Laboratory {
  id: number;
  name: string;
  code: string;
  building: string;
  room: string;
  lab_type: string;
  description: string;
  operating_open: string;
  operating_close: string;
  return_buffer_minutes: number;
  pickup_window_before_minutes: number;
  pickup_grace_minutes: number;
  max_qty_per_request: number;
  warning_threshold: number;
  ban_threshold: number;
  restriction_days: number;
  warning_policy_note: string;
  in_charges: LabMember[];
  primary_in_charge: LabMember | null;
  sessions: LabSession[];
  active_item_count: number;
  available_item_count: number;
  my_membership: { id: number; role: 'primary' | 'co_in_charge'; status: 'active' | 'pending' | 'rejected'; request_note?: string } | null;
  pending_join_count: number;
}

export interface InventoryItem {
  id: number;
  lab_id: number;
  lab_name?: string;
  lab_code?: string;
  lab_building?: string;
  lab_room?: string;
  operating_open?: string;
  operating_close?: string;
  return_buffer_minutes?: number;
  pickup_window_before_minutes?: number;
  pickup_grace_minutes?: number;
  max_qty_per_request?: number;
  item_type: 'equipment' | 'consumable';
  name: string;
  category: string;
  description: string;
  total_qty: number;
  available_qty: number;
  unavailable_qty: number;
  window_capacity?: number;
  window_reserved_qty?: number;
  window_available_qty?: number;
  unit: string;
  reorder_level: number;
  max_qty_override?: number | null;
  effective_max_qty?: number;
  condition: 'Good' | 'Fair' | 'Needs Repair' | 'Damaged' | 'Unavailable';
  storage_location: string;
  serial_number: string;
  expiry_date: string | null;
  lot_number: string;
  safety_note: string;
  is_active: boolean;
  stock_status: 'In Stock' | 'Low Stock' | 'Out of Stock';
  expiry_status: 'Valid' | 'Expiring Soon' | 'Expired' | null;
  attachment_count?: number;
  in_charges?: { full_name: string; role: string; email?: string }[];
  created_at?: string;
  updated_at?: string;
}

export interface BorrowRequest {
  id: number;
  request_code: string;
  lab_id: number;
  lab_name: string;
  lab_code: string;
  lab_building?: string;
  lab_room?: string;
  item_id: number;
  item_name: string;
  item_category?: string;
  item_unit: string;
  item_available_qty?: number;
  slot_available_qty?: number;
  serial_number?: string;
  student_id_fk: number;
  student_name?: string;
  student_code?: string;
  student_email?: string;
  program_section?: string;
  student_warning_count?: number;
  student_eligibility?: string;
  request_type: 'equipment' | 'consumable';
  quantity: number;
  returned_qty: number;
  purpose: string;
  is_group_request: number;
  group_section: string;
  group_subject: string;
  session_id: number | null;
  session_label: string;
  window_start: string | null;
  window_end: string | null;
  pickup_opens_at: string | null;
  scheduled_pickup: string;
  return_deadline_at: string | null;
  pickup_expires_at: string | null;
  status:
  | 'Pending'
  | 'Approved'
  | 'Released'
  | 'Issued'
  | 'Returned'
  | 'Rejected'
  | 'Unreleased'
  | 'Expired'
  | 'Overdue'
  | 'Cancelled';
  student_id_verified: number;
  handled_by: number | null;
  handled_by_name: string;
  handled_at: string | null;
  rejection_reason: string;
  release_notes: string;
  version: number;
  earlier_pending_count?: number;
  earlier_request_codes?: string[];
  created_at: string;
}

export interface NotificationItem {
  id: number;
  title: string;
  message: string;
  category: string;
  link: string;
  is_read: number;
  created_at: string;
}

export interface WarningRecord {
  id: number;
  student_id_fk: number;
  lab_id: number;
  lab_name: string;
  lab_code: string;
  request_code?: string;
  warning_type: 'Overdue' | 'Damage' | 'Policy Violation';
  reason: string;
  status: 'Active' | 'Cleared' | 'Adjusted';
  issued_by_name: string | null;
  cleared_by_name: string | null;
  clear_reason: string;
  cleared_at: string | null;
  created_at: string;
  can_manage?: boolean;
}

export interface SchoolWidePolicy {
  scope: string;
  restriction_threshold: number;
  ban_threshold: number;
  restriction_days: number;
  description: string;
}
