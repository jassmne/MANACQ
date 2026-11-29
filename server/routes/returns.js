const express = require('express');
const { db, runTransaction, asyncHandler } = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const {
  getInstructorLabIds,
  getInstructorMembership,
  syncEquipmentLiveAvailability,
  logAudit,
  createNotification,
  generateCode,
  sweepAutomaticStatuses,
} = require('../utils/helpers');

const router = express.Router();

// List ALL Approved / Released / Overdue equipment & Issued consumables for instructor's department labs
router.get(
  '/active',
  authenticate,
  requireRole('instructor'),
  asyncHandler(async (req, res) => {
    await sweepAutomaticStatuses();
    const labIds = await getInstructorLabIds(req.user.id);
    if (labIds.length === 0) return res.json({ active_borrows: [], issued_consumables: [] });

    const { lab_id } = req.query;
    const inClause = labIds.map(() => '?').join(',');
    const conditions = [
      `r.lab_id IN (${inClause})`,
      "r.request_type = 'equipment'",
      "r.status IN ('Approved', 'Released', 'Overdue')",
    ];
    const params = [...labIds];

    const consConditions = [
      `r.lab_id IN (${inClause})`,
      "r.request_type = 'consumable'",
      "r.status = 'Issued'",
    ];
    const consParams = [...labIds];

    if (lab_id && Number(lab_id) > 0) {
      conditions.push('r.lab_id = ?');
      params.push(Number(lab_id));
      consConditions.push('r.lab_id = ?');
      consParams.push(Number(lab_id));
    }

    const rows = await db.all(
      `SELECT r.*,
              i.name AS item_name, i.unit AS item_unit, i.serial_number, i.condition AS item_condition,
              l.name AS lab_name, l.code AS lab_code,
              u.full_name AS student_name, u.student_id AS student_code, u.program_section
       FROM borrow_requests r
       JOIN inventory_items i ON i.id = r.item_id
       JOIN laboratories l ON l.id = r.lab_id
       JOIN users u ON u.id = r.student_id_fk
       WHERE ${conditions.join(' AND ')}
       ORDER BY CASE WHEN r.status = 'Overdue' THEN 0 WHEN r.status = 'Released' THEN 1 ELSE 2 END, r.return_deadline_at ASC`,
      ...params
    );

    const issuedConsumables = await db.all(
      `SELECT r.*,
              i.name AS item_name, i.unit AS item_unit,
              l.name AS lab_name, l.code AS lab_code,
              u.full_name AS student_name, u.student_id AS student_code, u.program_section
       FROM borrow_requests r
       JOIN inventory_items i ON i.id = r.item_id
       JOIN laboratories l ON l.id = r.lab_id
       JOIN users u ON u.id = r.student_id_fk
       WHERE ${consConditions.join(' AND ')}
       ORDER BY COALESCE(r.handled_at, r.created_at) DESC LIMIT 100`,
      ...consParams
    );

    return res.json({ active_borrows: rows, issued_consumables: issuedConsumables });
  })
);

// Process full or partial equipment return (Good, Damaged, Missing)
router.post(
  '/process',
  authenticate,
  requireRole('instructor'),
  asyncHandler(async (req, res) => {
    const { request_id, qty_returned, condition_on_return, remarks = '' } = req.body;
    const reqId = Number(request_id);
    const qty = Number(qty_returned);

    if (!reqId || !qty || qty <= 0) {
      return res.status(400).json({ error: 'Valid request and returned quantity are required.' });
    }
    if (!['Good', 'Damaged', 'Missing'].includes(condition_on_return)) {
      return res.status(400).json({ error: 'Condition must be Good, Damaged, or Missing.' });
    }

    const result = await runTransaction(async () => {
      const request = await db.get(
        `SELECT r.*, i.name AS item_name, i.available_qty, i.total_qty, i.unavailable_qty, i.unit,
                l.name AS lab_name
         FROM borrow_requests r
         JOIN inventory_items i ON i.id = r.item_id
         JOIN laboratories l ON l.id = r.lab_id
         WHERE r.id = ?`,
        reqId
      );

      if (!request) return { error: 'Borrow request not found.', status: 404 };
      if (!(await getInstructorMembership(req.user.id, request.lab_id))) {
        return { error: 'Not authorized for this laboratory.', status: 403 };
      }
      if (!['Approved', 'Released', 'Overdue'].includes(request.status)) {
        return { error: `Request is not currently active for return (Status: ${request.status}).`, status: 400 };
      }

      const remaining = Number(request.quantity) - Number(request.returned_qty || 0);
      if (qty > remaining) {
        return { error: `Cannot process ${qty} items. Only ${remaining} remaining unreturned.`, status: 400 };
      }

      const newReturnedTotal = Number(request.returned_qty || 0) + qty;
      const isPartial = newReturnedTotal < Number(request.quantity);
      const nextRequestStatus = isPartial ? request.status : 'Returned';

      await db.run(
        `INSERT INTO return_records (request_id, lab_id, item_id, student_id_fk, qty_returned, condition_on_return, is_partial, remarks, processed_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        reqId,
        request.lab_id,
        request.item_id,
        request.student_id_fk,
        qty,
        condition_on_return,
        isPartial ? 1 : 0,
        String(remarks).trim(),
        req.user.id
      );

      await db.run(
        `UPDATE borrow_requests
         SET returned_qty = ?, status = ?, updated_at = datetime('now'), version = version + 1
         WHERE id = ?`,
        newReturnedTotal,
        nextRequestStatus,
        reqId
      );

      let breakageCode = null;

      if (condition_on_return === 'Good') {
        const prevAvail = Number(request.available_qty);
        await syncEquipmentLiveAvailability(request.item_id);
        const afterItem = await db.get('SELECT available_qty FROM inventory_items WHERE id = ?', request.item_id);
        const newAvail = Number(afterItem?.available_qty ?? prevAvail);

        await db.run(
          `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, reference_id, performed_by)
           VALUES (?, ?, 'Returned', ?, ?, ?, ?, ?, ?)`,
          request.item_id,
          request.lab_id,
          qty,
          prevAvail,
          newAvail,
          `Returned in Good condition${isPartial ? ' (Partial return)' : ''}`,
          request.request_code,
          req.user.id
        );
      } else {
        // Damaged or Missing: do NOT return to available pool; create Breakage/Damage Record
        breakageCode = generateCode('BRK');
        await db.run(
          `INSERT INTO breakage_records (report_code, lab_id, item_id, request_id, student_id_fk, quantity, condition, description, status, recorded_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?)`,
          breakageCode,
          request.lab_id,
          request.item_id,
          reqId,
          request.student_id_fk,
          qty,
          condition_on_return,
          String(remarks).trim() || `Returned as ${condition_on_return} on ${request.request_code}.`,
          req.user.id
        );

        if (condition_on_return === 'Missing') {
          const newTotal = Math.max(0, Number(request.total_qty) - qty);
          await db.run(`UPDATE inventory_items SET total_qty = ?, updated_at = datetime('now') WHERE id = ?`, newTotal, request.item_id);
        } else {
          // Damaged: increment unavailable_qty; if available_qty is 0, set condition Damaged
          const newUnavail = Number(request.unavailable_qty || 0) + qty;
          await db.run(
            `UPDATE inventory_items
             SET unavailable_qty = ?,
                 updated_at = datetime('now')
             WHERE id = ?`,
            newUnavail,
            request.item_id
          );
        }

        await syncEquipmentLiveAvailability(request.item_id);
        const afterDmg = await db.get('SELECT available_qty FROM inventory_items WHERE id = ?', request.item_id);
        if (condition_on_return === 'Damaged' && Number(afterDmg?.available_qty ?? 0) <= 0) {
          await db.run(`UPDATE inventory_items SET condition = 'Damaged', updated_at = datetime('now') WHERE id = ?`, request.item_id);
        }

        await db.run(
          `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, reference_id, performed_by)
           VALUES (?, ?, 'Damaged', 0, ?, ?, ?, ?, ?)`,
          request.item_id,
          request.lab_id,
          Number(request.available_qty),
          Number(afterDmg?.available_qty ?? request.available_qty),
          `${condition_on_return} (${qty} ${request.unit}) logged as ${breakageCode}. ${String(remarks).trim()}`,
          request.request_code,
          req.user.id
        );
      }

      await createNotification({
        userId: request.student_id_fk,
        title: isPartial ? 'Partial Equipment Return Recorded' : 'Equipment Return Completed',
        message: `${qty} ${request.unit} of ${request.item_name} (${request.request_code}) processed as ${condition_on_return} by ${req.user.full_name}.${
          breakageCode ? ` Incident report ${breakageCode} was filed.` : ''
        }`,
        category: condition_on_return === 'Good' ? 'request' : 'warning',
        link: '/student/history',
      });

      await logAudit({
        labId: request.lab_id,
        user: req.user,
        action: 'PROCESS_RETURN',
        entityType: 'borrow_request',
        entityId: request.request_code,
        details: `Processed return of ${qty}/${request.quantity} ${request.item_name} (${condition_on_return})${
          breakageCode ? `; filed ${breakageCode}` : ''
        }.`,
      });

      return { ok: true, isPartial, breakageCode };
    });

    if (result.error) return res.status(result.status).json({ error: result.error });
    return res.json({
      message: result.isPartial
        ? 'Partial return recorded.'
        : `Return completed.${result.breakageCode ? ` Breakage record ${result.breakageCode} created.` : ''}`,
      breakage_code: result.breakageCode,
    });
  })
);

// List Breakage/Damage Records for assigned labs
router.get(
  '/breakage',
  authenticate,
  requireRole('instructor'),
  asyncHandler(async (req, res) => {
    const labIds = await getInstructorLabIds(req.user.id);
    if (labIds.length === 0) return res.json({ records: [] });

    const { lab_id } = req.query;
    const conditions = [`b.lab_id IN (${labIds.map(() => '?').join(',')})`];
    const params = [...labIds];

    if (lab_id && Number(lab_id) > 0) {
      conditions.push('b.lab_id = ?');
      params.push(Number(lab_id));
    }

    const rows = await db.all(
      `SELECT b.*,
              i.name AS item_name, i.serial_number, i.unit, i.category,
              l.name AS lab_name, l.code AS lab_code, l.building, l.room,
              s.full_name AS student_name, s.student_id AS student_code, s.program_section,
              u.full_name AS recorded_by_name, u.employee_id AS recorded_by_emp_id,
              r.request_code
       FROM breakage_records b
       JOIN inventory_items i ON i.id = b.item_id
       JOIN laboratories l ON l.id = b.lab_id
       LEFT JOIN users s ON s.id = b.student_id_fk
       LEFT JOIN users u ON u.id = b.recorded_by
       LEFT JOIN borrow_requests r ON r.id = b.request_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY b.created_at DESC`,
      ...params
    );

    return res.json({ records: rows });
  })
);

// Manually record a breakage/damage incident
router.post(
  '/breakage',
  authenticate,
  requireRole('instructor'),
  asyncHandler(async (req, res) => {
    const { lab_id, item_id, student_id_code, quantity = 1, condition = 'Damaged', description } = req.body;
    const labId = Number(lab_id);
    const itemId = Number(item_id);
    const qty = Number(quantity);

    if (!(await getInstructorMembership(req.user.id, labId))) {
      return res.status(403).json({ error: 'Not authorized for this laboratory.' });
    }
    if (!itemId || !description || !String(description).trim()) {
      return res.status(400).json({ error: 'Item and incident description are required.' });
    }

    const item = await db.get('SELECT * FROM inventory_items WHERE id = ? AND lab_id = ?', itemId, labId);
    if (!item) return res.status(404).json({ error: 'Item not found in this laboratory.' });

    let studentFk = null;
    if (student_id_code && String(student_id_code).trim()) {
      const st = await db.get(
        "SELECT id FROM users WHERE student_id = ? AND role = 'student'",
        String(student_id_code).trim()
      );
      if (!st) return res.status(404).json({ error: `No student found with Student ID ${student_id_code}.` });
      studentFk = st.id;
    }

    const reportCode = generateCode('BRK');
    await runTransaction(async () => {
      await db.run(
        `INSERT INTO breakage_records (report_code, lab_id, item_id, student_id_fk, quantity, condition, description, status, recorded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Open', ?)`,
        reportCode,
        labId,
        itemId,
        studentFk,
        qty,
        condition,
        description.trim(),
        req.user.id
      );

      const deduct = Math.min(Number(item.available_qty), qty);
      if (deduct > 0) {
        const newAvail = Number(item.available_qty) - deduct;
        const newUnavail = Number(item.unavailable_qty || 0) + (condition === 'Damaged' ? deduct : 0);
        const newTotal = condition === 'Missing' ? Math.max(0, Number(item.total_qty) - deduct) : Number(item.total_qty);
        const nextCondition = newAvail === 0 && condition === 'Damaged' ? 'Damaged' : item.condition;

        await db.run(
          `UPDATE inventory_items
           SET available_qty = ?, total_qty = ?, unavailable_qty = ?,
               condition = ?,
               updated_at = datetime('now')
           WHERE id = ?`,
          newAvail,
          newTotal,
          newUnavail,
          nextCondition,
          itemId
        );

        await db.run(
          `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, reference_id, performed_by)
           VALUES (?, ?, 'Damaged', ?, ?, ?, ?, ?, ?)`,
          itemId,
          labId,
          -deduct,
          Number(item.available_qty),
          newAvail,
          description.trim(),
          reportCode,
          req.user.id
        );
      }

      await logAudit({
        labId,
        user: req.user,
        action: 'RECORD_BREAKAGE',
        entityType: 'breakage_record',
        entityId: reportCode,
        details: `Logged ${condition} (${qty} ${item.unit}) for ${item.name}.`,
      });
    });

    return res.status(201).json({ message: `Breakage record ${reportCode} logged.`, report_code: reportCode });
  })
);

// List Repair Records for assigned labs
router.get(
  '/repairs',
  authenticate,
  requireRole('instructor'),
  asyncHandler(async (req, res) => {
    const labIds = await getInstructorLabIds(req.user.id);
    if (labIds.length === 0) return res.json({ repairs: [] });

    const { lab_id } = req.query;
    const conditions = [`rr.lab_id IN (${labIds.map(() => '?').join(',')})`];
    const params = [...labIds];

    if (lab_id && Number(lab_id) > 0) {
      conditions.push('rr.lab_id = ?');
      params.push(Number(lab_id));
    }

    const rows = await db.all(
      `SELECT rr.*,
              i.name AS item_name, i.serial_number, i.unit, i.condition AS item_condition,
              l.name AS lab_name, l.code AS lab_code, l.building, l.room,
              u.full_name AS recorded_by_name, u.employee_id AS recorded_by_emp_id,
              b.report_code AS breakage_code
       FROM repair_records rr
       JOIN inventory_items i ON i.id = rr.item_id
       JOIN laboratories l ON l.id = rr.lab_id
       LEFT JOIN users u ON u.id = rr.recorded_by
       LEFT JOIN breakage_records b ON b.id = rr.breakage_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY CASE WHEN rr.status = 'In Progress' THEN 0 ELSE 1 END, rr.created_at DESC`,
      ...params
    );

    return res.json({ repairs: rows });
  })
);

// Create Repair Record -> marks item Unavailable while being repaired
router.post(
  '/repairs',
  authenticate,
  requireRole('instructor'),
  asyncHandler(async (req, res) => {
    const { lab_id, item_id, breakage_id = null, quantity = 1, issue_description, vendor_or_technician = '' } = req.body;
    const labId = Number(lab_id);
    const itemId = Number(item_id);
    const qty = Number(quantity) || 1;

    if (!(await getInstructorMembership(req.user.id, labId))) {
      return res.status(403).json({ error: 'Not authorized for this laboratory.' });
    }
    if (!itemId || !issue_description || !String(issue_description).trim()) {
      return res.status(400).json({ error: 'Item and issue description are required.' });
    }

    const item = await db.get('SELECT * FROM inventory_items WHERE id = ? AND lab_id = ?', itemId, labId);
    if (!item) return res.status(404).json({ error: 'Item not found in this laboratory.' });

    const repairCode = generateCode('REP');

    await runTransaction(async () => {
      await db.run(
        `INSERT INTO repair_records (repair_code, lab_id, item_id, breakage_id, quantity, issue_description, vendor_or_technician, status, recorded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'In Progress', ?)`,
        repairCode,
        labId,
        itemId,
        breakage_id ? Number(breakage_id) : null,
        qty,
        issue_description.trim(),
        String(vendor_or_technician).trim(),
        req.user.id
      );

      if (breakage_id) {
        await db.run(
          `UPDATE breakage_records SET status = 'Under Repair', updated_at = datetime('now') WHERE id = ?`,
          Number(breakage_id)
        );
      }

      // If not coming from an already-unreturned breakage pool, deduct from available_qty
      const deductFromAvail = breakage_id ? 0 : Math.min(Number(item.available_qty), qty);
      const newAvail = Number(item.available_qty) - deductFromAvail;
      const newUnavail = Number(item.unavailable_qty || 0) + deductFromAvail;
      const nextCondition = newAvail <= 0 ? 'Unavailable' : 'Needs Repair';

      await db.run(
        `UPDATE inventory_items
         SET available_qty = ?,
             unavailable_qty = ?,
             condition = ?,
             updated_at = datetime('now')
         WHERE id = ?`,
        newAvail,
        newUnavail,
        nextCondition,
        itemId
      );

      await db.run(
        `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, reference_id, performed_by)
         VALUES (?, ?, 'Repair Out', ?, ?, ?, ?, ?, ?)`,
        itemId,
        labId,
        -deductFromAvail,
        Number(item.available_qty),
        newAvail,
        `Marked Unavailable for repair: ${issue_description.trim()}`,
        repairCode,
        req.user.id
      );

      await logAudit({
        labId,
        user: req.user,
        action: 'START_REPAIR',
        entityType: 'repair_record',
        entityId: repairCode,
        details: `Sent ${qty} ${item.unit} of ${item.name} for repair (marked Unavailable).`,
      });
    });

    return res.status(201).json({ message: `Repair record ${repairCode} created. Item marked Unavailable during repair.` });
  })
);

// Complete or mark Unrepairable a repair record
router.post(
  '/repairs/:id/complete',
  authenticate,
  requireRole('instructor'),
  asyncHandler(async (req, res) => {
    const repairId = Number(req.params.id);
    const { outcome = 'Completed', resolution_notes = '' } = req.body;
    if (!['Completed', 'Unrepairable'].includes(outcome)) {
      return res.status(400).json({ error: 'Outcome must be Completed or Unrepairable.' });
    }

    const repair = await db.get('SELECT * FROM repair_records WHERE id = ?', repairId);
    if (!repair) return res.status(404).json({ error: 'Repair record not found.' });
    if (!(await getInstructorMembership(req.user.id, repair.lab_id))) {
      return res.status(403).json({ error: 'Not authorized for this laboratory.' });
    }
    if (repair.status !== 'In Progress') {
      return res.status(400).json({ error: 'Repair record is already closed.' });
    }

    const item = await db.get('SELECT * FROM inventory_items WHERE id = ?', repair.item_id);

    await runTransaction(async () => {
      await db.run(
        `UPDATE repair_records
         SET status = ?, completed_at = datetime('now'), resolution_notes = ?, updated_at = datetime('now')
         WHERE id = ?`,
        outcome,
        String(resolution_notes).trim(),
        repairId
      );

      if (repair.breakage_id) {
        await db.run(
          `UPDATE breakage_records SET status = 'Resolved', updated_at = datetime('now') WHERE id = ?`,
          repair.breakage_id
        );
      }

      const qty = Number(repair.quantity);
      const nextUnavail = Math.max(0, Number(item.unavailable_qty || 0) - qty);

      if (outcome === 'Completed') {
        const nextAvail = Number(item.available_qty) + qty;
        await db.run(
          `UPDATE inventory_items
           SET available_qty = ?, unavailable_qty = ?, condition = 'Good', updated_at = datetime('now')
           WHERE id = ?`,
          nextAvail,
          nextUnavail,
          item.id
        );

        await db.run(
          `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, reference_id, performed_by)
           VALUES (?, ?, 'Repair Complete', ?, ?, ?, ?, ?, ?)`,
          item.id,
          repair.lab_id,
          qty,
          Number(item.available_qty),
          nextAvail,
          resolution_notes.trim() || 'Repair completed and restored to Good condition',
          repair.repair_code,
          req.user.id
        );
      } else {
        const nextTotal = Math.max(Number(item.available_qty), Number(item.total_qty) - qty);
        const nextCondition = Number(item.available_qty) > 0 ? 'Good' : 'Damaged';
        await db.run(
          `UPDATE inventory_items
           SET total_qty = ?, unavailable_qty = ?,
               condition = ?,
               updated_at = datetime('now')
           WHERE id = ?`,
          nextTotal,
          nextUnavail,
          nextCondition,
          item.id
        );

        await db.run(
          `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, reference_id, performed_by)
           VALUES (?, ?, 'Write-off', ?, ?, ?, ?, ?, ?)`,
          item.id,
          repair.lab_id,
          -qty,
          Number(item.total_qty),
          nextTotal,
          resolution_notes.trim() || 'Marked unrepairable after maintenance assessment',
          repair.repair_code,
          req.user.id
        );
      }

      await logAudit({
        labId: repair.lab_id,
        user: req.user,
        action: 'COMPLETE_REPAIR',
        entityType: 'repair_record',
        entityId: repair.repair_code,
        details: `Marked repair ${repair.repair_code} as ${outcome}. ${resolution_notes}`,
      });
    });

    return res.json({ message: `Repair ${repair.repair_code} marked as ${outcome}.` });
  })
);

module.exports = router;
