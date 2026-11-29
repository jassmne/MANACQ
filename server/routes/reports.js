const express = require('express');
const { db, asyncHandler } = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { computeStockStatus, getInstructorLabIds, sweepAutomaticStatuses } = require('../utils/helpers');

const router = express.Router();

router.get(
  '/:type',
  authenticate,
  requireRole('instructor'),
  asyncHandler(async (req, res) => {
    await sweepAutomaticStatuses();

    const reportType = req.params.type;
    const myLabIds = await getInstructorLabIds(req.user.id);
    if (myLabIds.length === 0) {
      return res.json({ report_type: reportType, rows: [], summary: {} });
    }

    const { lab_id, from, to } = req.query;
    let scopedLabIds = myLabIds;
    if (lab_id && Number(lab_id) > 0) {
      const requestedLabId = Number(lab_id);
      if (!myLabIds.includes(requestedLabId)) {
        return res.status(403).json({ error: 'Not authorized to view reports for this laboratory.' });
      }
      scopedLabIds = [requestedLabId];
    }

    const inClause = scopedLabIds.map(() => '?').join(',');
    const dateFilter = (col) => {
      const clauses = [];
      const p = [];
      if (from) {
        clauses.push(`date(${col}) >= date(?)`);
        p.push(from);
      }
      if (to) {
        clauses.push(`date(${col}) <= date(?)`);
        p.push(to);
      }
      return { sql: clauses.length ? ' AND ' + clauses.join(' AND ') : '', params: p };
    };

    if (reportType === 'inventory-summary') {
      const rawRows = await db.all(
        `SELECT i.id, l.name AS laboratory, l.code AS lab_code, i.name AS item_name, i.item_type,
                i.category, i.serial_number, i.total_qty, i.available_qty, i.unavailable_qty,
                i.unit, i.reorder_level, i.condition, i.storage_location, i.is_active
         FROM inventory_items i
         JOIN laboratories l ON l.id = i.lab_id
         WHERE i.lab_id IN (${inClause})
         ORDER BY l.name, i.item_type, i.name`,
        ...scopedLabIds
      );
      const rows = rawRows.map((r) => ({ ...r, stock_status: computeStockStatus(r), active: r.is_active ? 'Active' : 'Inactive' }));

      return res.json({ report_type: reportType, title: 'Inventory Summary Report', rows });
    }

    if (reportType === 'borrowing-activity') {
      const df = dateFilter('r.created_at');
      const rows = await db.all(
        `SELECT r.request_code, l.name AS laboratory, r.session_label, u.student_id, u.full_name AS student_name,
                i.name AS item_name, r.request_type, r.quantity, i.unit, r.status,
                r.window_start, r.window_end, r.return_deadline_at, r.handled_by_name, r.created_at
         FROM borrow_requests r
         JOIN laboratories l ON l.id = r.lab_id
         JOIN inventory_items i ON i.id = r.item_id
         JOIN users u ON u.id = r.student_id_fk
         WHERE r.lab_id IN (${inClause})${df.sql}
         ORDER BY r.created_at DESC`,
        ...scopedLabIds,
        ...df.params
      );

      return res.json({ report_type: reportType, title: 'Borrowing & Issuance Activity Report', rows });
    }

    if (reportType === 'overdue-equipment') {
      const df = dateFilter('r.return_deadline_at');
      const rows = await db.all(
        `SELECT r.request_code, l.name AS laboratory, u.student_id, u.full_name AS student_name,
                u.program_section, i.name AS item_name, r.quantity, r.returned_qty,
                r.return_deadline_at, r.handled_by_name
         FROM borrow_requests r
         JOIN laboratories l ON l.id = r.lab_id
         JOIN inventory_items i ON i.id = r.item_id
         JOIN users u ON u.id = r.student_id_fk
         WHERE r.lab_id IN (${inClause}) AND r.status = 'Overdue'${df.sql}
         ORDER BY r.return_deadline_at ASC`,
        ...scopedLabIds,
        ...df.params
      );

      return res.json({ report_type: reportType, title: 'Overdue Equipment Report', rows });
    }

    if (reportType === 'equipment-conditions') {
      const rows = await db.all(
        `SELECT l.name AS laboratory, i.name AS item_name, i.serial_number, i.category,
                i.total_qty, i.available_qty, i.unavailable_qty, i.condition, i.storage_location, i.updated_at
         FROM inventory_items i
         JOIN laboratories l ON l.id = i.lab_id
         WHERE i.lab_id IN (${inClause}) AND i.item_type = 'equipment'
         ORDER BY CASE i.condition WHEN 'Unavailable' THEN 0 WHEN 'Damaged' THEN 1 WHEN 'Needs Repair' THEN 2 WHEN 'Fair' THEN 3 ELSE 4 END, i.name`,
        ...scopedLabIds
      );

      return res.json({ report_type: reportType, title: 'Equipment Conditions & Availability Report', rows });
    }

    if (reportType === 'low-stock') {
      const rawRows = await db.all(
        `SELECT l.name AS laboratory, i.name AS item_name, i.item_type, i.category,
                i.available_qty, i.total_qty, i.reorder_level, i.unit, i.storage_location
         FROM inventory_items i
         JOIN laboratories l ON l.id = i.lab_id
         WHERE i.lab_id IN (${inClause}) AND i.is_active = 1 AND i.available_qty <= i.reorder_level
         ORDER BY i.available_qty ASC, l.name`,
        ...scopedLabIds
      );
      const rows = rawRows.map((r) => ({ ...r, stock_status: computeStockStatus(r) }));

      return res.json({ report_type: reportType, title: 'Low Stock & Reorder Alert Report', rows });
    }

    if (reportType === 'expiring-items') {
      const rawRows = await db.all(
        `SELECT l.name AS laboratory, i.name AS item_name, i.category, i.lot_number,
                i.available_qty, i.unit, i.expiry_date, i.safety_note
         FROM inventory_items i
         JOIN laboratories l ON l.id = i.lab_id
         WHERE i.lab_id IN (${inClause})
           AND i.item_type = 'consumable'
           AND i.is_active = 1
           AND i.expiry_date IS NOT NULL
           AND i.expiry_date != ''
           AND date(i.expiry_date) <= date('now', '+60 days')
         ORDER BY date(i.expiry_date) ASC`,
        ...scopedLabIds
      );
      const rows = rawRows.map((r) => {
        const days = Math.ceil((new Date(r.expiry_date).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
        return {
          ...r,
          days_remaining: days,
          expiry_status: days < 0 ? 'Expired' : days <= 30 ? 'Expiring Soon' : 'Upcoming (<60d)',
        };
      });

      return res.json({ report_type: reportType, title: 'Expiring & Expired Consumables Report', rows });
    }

    if (reportType === 'breakage') {
      const df = dateFilter('b.incident_date');
      const rows = await db.all(
        `SELECT b.report_code, l.name AS laboratory, i.name AS item_name, i.serial_number,
                b.quantity, b.condition, b.status, s.student_id, s.full_name AS student_name,
                b.description, u.full_name AS recorded_by, b.incident_date
         FROM breakage_records b
         JOIN laboratories l ON l.id = b.lab_id
         JOIN inventory_items i ON i.id = b.item_id
         LEFT JOIN users s ON s.id = b.student_id_fk
         LEFT JOIN users u ON u.id = b.recorded_by
         WHERE b.lab_id IN (${inClause})${df.sql}
         ORDER BY b.incident_date DESC`,
        ...scopedLabIds,
        ...df.params
      );

      return res.json({ report_type: reportType, title: 'Breakage, Damage & Missing Equipment Report', rows });
    }

    if (reportType === 'stock-movement') {
      const df = dateFilter('sm.created_at');
      const rows = await db.all(
        `SELECT sm.created_at, l.name AS laboratory, i.name AS item_name, sm.movement_type,
                sm.qty_change, sm.previous_qty, sm.new_qty, i.unit, sm.reference_id,
                sm.reason, u.full_name AS performed_by
         FROM stock_movements sm
         JOIN laboratories l ON l.id = sm.lab_id
         JOIN inventory_items i ON i.id = sm.item_id
         LEFT JOIN users u ON u.id = sm.performed_by
         WHERE sm.lab_id IN (${inClause})${df.sql}
         ORDER BY sm.created_at DESC LIMIT 500`,
        ...scopedLabIds,
        ...df.params
      );

      return res.json({ report_type: reportType, title: 'Stock Movement & Reconciliation Ledger', rows });
    }

    return res.status(400).json({ error: `Unknown report type: ${reportType}` });
  })
);

module.exports = router;
