const express = require('express');
const { db } = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { getInstructorLabIds, getStudentCollegeFromProgram, studentCanAccessLab, sweepAutomaticStatuses } = require('../utils/helpers');

const router = express.Router();

// Audit trail (Instructor sees only their assigned labs)
router.get('/audit', authenticate, requireRole('instructor'), (req, res) => {
  const labIds = getInstructorLabIds(req.user.id);
  if (labIds.length === 0) return res.json({ logs: [] });

  const { lab_id, search } = req.query;
  const conditions = [`a.lab_id IN (${labIds.map(() => '?').join(',')})`];
  const params = [...labIds];

  if (lab_id && Number(lab_id) > 0) {
    conditions.push('a.lab_id = ?');
    params.push(Number(lab_id));
  }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    conditions.push('(a.user_name LIKE ? OR a.action LIKE ? OR a.details LIKE ? OR a.entity_id LIKE ?)');
    params.push(q, q, q, q);
  }

  const logs = db
    .prepare(
      `SELECT a.*, l.name AS lab_name, l.code AS lab_code
       FROM audit_logs a
       LEFT JOIN laboratories l ON l.id = a.lab_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY a.created_at DESC LIMIT 200`
    )
    .all(...params);

  return res.json({ logs });
});

// Student Dashboard summary
router.get('/dashboard/student', authenticate, requireRole('student'), (req, res) => {
  sweepAutomaticStatuses();

  const studentCollege = req.user.department || getStudentCollegeFromProgram(req.user.program_section);
  const allLabs = db.prepare('SELECT id, name, code, department FROM laboratories ORDER BY name ASC').all();
  const allowedLabs = allLabs.filter((l) => studentCanAccessLab(req.user, l));
  const allowedLabIds = allowedLabs.map((l) => l.id);

  let mySchedules = [];
  if (allowedLabIds.length > 0 && req.user.program_section) {
    const placeholders = allowedLabIds.map(() => '?').join(',');
    mySchedules = db
      .prepare(
        `SELECT s.*, l.name AS lab_name, l.code AS lab_code, u.full_name AS instructor_name
         FROM lab_sessions s
         JOIN laboratories l ON l.id = s.lab_id
         LEFT JOIN users u ON u.id = s.instructor_id
         WHERE s.lab_id IN (${placeholders})
           AND s.is_active = 1
           AND lower(trim(s.section)) = lower(trim(?))
         ORDER BY CASE s.day_of_week
           WHEN 'Monday' THEN 1 WHEN 'Tuesday' THEN 2 WHEN 'Wednesday' THEN 3
           WHEN 'Thursday' THEN 4 WHEN 'Friday' THEN 5 WHEN 'Saturday' THEN 6 ELSE 7 END,
           s.start_time ASC`
      )
      .all(...allowedLabIds, req.user.program_section);
  }

  const counts = db
    .prepare(
      `SELECT
        SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) AS pending_requests,
        SUM(CASE WHEN status = 'Approved' THEN 1 ELSE 0 END) AS ready_for_pickup,
        SUM(CASE WHEN status IN ('Released', 'Overdue') THEN 1 ELSE 0 END) AS active_borrowed,
        SUM(CASE WHEN status = 'Overdue' THEN 1 ELSE 0 END) AS overdue_items
       FROM borrow_requests
       WHERE student_id_fk = ?`
    )
    .get(req.user.id);

  const returnReminders = db
    .prepare(
      `SELECT r.*, i.name AS item_name, i.unit, l.name AS lab_name, l.code AS lab_code
       FROM borrow_requests r
       JOIN inventory_items i ON i.id = r.item_id
       JOIN laboratories l ON l.id = r.lab_id
       WHERE r.student_id_fk = ? AND r.status IN ('Released', 'Overdue', 'Approved')
       ORDER BY CASE WHEN r.status = 'Overdue' THEN 0 WHEN r.status = 'Approved' THEN 1 ELSE 2 END,
                r.return_deadline_at ASC LIMIT 8`
    )
    .all(req.user.id);

  const recentRequests = db
    .prepare(
      `SELECT r.*, i.name AS item_name, i.unit, l.name AS lab_name
       FROM borrow_requests r
       JOIN inventory_items i ON i.id = r.item_id
       JOIN laboratories l ON l.id = r.lab_id
       WHERE r.student_id_fk = ?
       ORDER BY r.created_at DESC LIMIT 6`
    )
    .all(req.user.id);

  return res.json({
    stats: {
      pending_requests: Number(counts?.pending_requests || 0),
      ready_for_pickup: Number(counts?.ready_for_pickup || 0),
      active_borrowed: Number(counts?.active_borrowed || 0),
      overdue_items: Number(counts?.overdue_items || 0),
      student_college: studentCollege,
      allowed_labs_count: allowedLabs.length,
      my_schedules_count: mySchedules.length,
    },
    allowed_labs: allowedLabs,
    my_schedules: mySchedules,
    return_reminders: returnReminders,
    recent_requests: recentRequests,
  });
});

// Instructor Dashboard summary (strictly assigned labs)
router.get('/dashboard/instructor', authenticate, requireRole('instructor'), (req, res) => {
  sweepAutomaticStatuses();

  const labIds = getInstructorLabIds(req.user.id);
  if (labIds.length === 0) {
    return res.json({
      has_labs: false,
      stats: {
        assigned_labs: 0,
        pending_requests: 0,
        approved_awaiting_pickup: 0,
        released_awaiting_return: 0,
        overdue_items: 0,
        low_stock_items: 0,
        expiring_items: 0,
        active_repairs: 0,
      },
      pending_queue: [],
      overdue_list: [],
      low_stock_list: [],
      expiring_list: [],
    });
  }

  const inClause = labIds.map(() => '?').join(',');

  const reqCounts = db
    .prepare(
      `SELECT
        SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) AS pending_requests,
        SUM(CASE WHEN status = 'Approved' THEN 1 ELSE 0 END) AS approved_awaiting_pickup,
        SUM(CASE WHEN status = 'Released' THEN 1 ELSE 0 END) AS released_awaiting_return,
        SUM(CASE WHEN status = 'Overdue' THEN 1 ELSE 0 END) AS overdue_items
       FROM borrow_requests
       WHERE lab_id IN (${inClause})`
    )
    .get(...labIds);

  const lowStockList = db
    .prepare(
      `SELECT i.id, i.name, i.item_type, i.available_qty, i.reorder_level, i.unit, l.name AS lab_name, l.code AS lab_code
       FROM inventory_items i
       JOIN laboratories l ON l.id = i.lab_id
       WHERE i.lab_id IN (${inClause}) AND i.is_active = 1 AND i.available_qty <= i.reorder_level
       ORDER BY i.available_qty ASC LIMIT 8`
    )
    .all(...labIds);

  const expiringList = db
    .prepare(
      `SELECT i.id, i.name, i.available_qty, i.unit, i.expiry_date, i.lot_number, l.name AS lab_name
       FROM inventory_items i
       JOIN laboratories l ON l.id = i.lab_id
       WHERE i.lab_id IN (${inClause})
         AND i.item_type = 'consumable'
         AND i.is_active = 1
         AND i.expiry_date IS NOT NULL
         AND date(i.expiry_date) <= date('now', '+30 days')
       ORDER BY date(i.expiry_date) ASC LIMIT 8`
    )
    .all(...labIds);

  const activeRepairs = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM repair_records WHERE lab_id IN (${inClause}) AND status = 'In Progress'`
    )
    .get(...labIds);

  const pendingQueue = db
    .prepare(
      `SELECT r.*, i.name AS item_name, i.unit, l.name AS lab_name, u.full_name AS student_name, u.student_id AS student_code
       FROM borrow_requests r
       JOIN inventory_items i ON i.id = r.item_id
       JOIN laboratories l ON l.id = r.lab_id
       JOIN users u ON u.id = r.student_id_fk
       WHERE r.lab_id IN (${inClause}) AND r.status = 'Pending'
       ORDER BY r.created_at ASC LIMIT 6`
    )
    .all(...labIds);

  const overdueList = db
    .prepare(
      `SELECT r.*, i.name AS item_name, i.unit, l.name AS lab_name, u.full_name AS student_name, u.student_id AS student_code
       FROM borrow_requests r
       JOIN inventory_items i ON i.id = r.item_id
       JOIN laboratories l ON l.id = r.lab_id
       JOIN users u ON u.id = r.student_id_fk
       WHERE r.lab_id IN (${inClause}) AND r.status = 'Overdue'
       ORDER BY r.return_deadline_at ASC LIMIT 6`
    )
    .all(...labIds);

  const mySchedulesCount = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM lab_sessions WHERE lab_id IN (${inClause}) AND instructor_id = ? AND is_active = 1`
    )
    .get(...labIds, req.user.id);

  return res.json({
    has_labs: true,
    stats: {
      assigned_labs: labIds.length,
      my_schedules_count: Number(mySchedulesCount?.cnt || 0),
      pending_requests: Number(reqCounts?.pending_requests || 0),
      approved_awaiting_pickup: Number(reqCounts?.approved_awaiting_pickup || 0),
      released_awaiting_return: Number(reqCounts?.released_awaiting_return || 0),
      overdue_items: Number(reqCounts?.overdue_items || 0),
      low_stock_items: lowStockList.length,
      expiring_items: expiringList.length,
      active_repairs: Number(activeRepairs?.cnt || 0),
    },
    pending_queue: pendingQueue,
    overdue_list: overdueList,
    low_stock_list: lowStockList,
    expiring_list: expiringList,
  });
});

module.exports = router;
