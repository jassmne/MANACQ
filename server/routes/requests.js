const express = require('express');
const { db, runTransaction, asyncHandler } = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const {
  getInstructorLabIds,
  getInstructorMembership,
  isWithinOperatingHours,
  computeClampedPickupOpensIso,
  getStudentCollegeFromProgram,
  studentCanAccessLab,
  getEffectiveMaxQty,
  getTimeWindowAvailability,
  syncEquipmentLiveAvailability,
  logAudit,
  createNotification,
  notifyLabInstructors,
  generateCode,
  sweepAutomaticStatuses,
} = require('../utils/helpers');

const router = express.Router();

// Student: View ONLY their own requests & borrowing history
router.get(
  '/my',
  authenticate,
  requireRole('student'),
  asyncHandler(async (req, res) => {
    await sweepAutomaticStatuses();

    const { status, history_filter, request_type } = req.query;
    const conditions = ['r.student_id_fk = ?'];
    const params = [req.user.id];

    if (status && status !== 'all') {
      conditions.push('r.status = ?');
      params.push(status);
    }
    if (request_type && ['equipment', 'consumable'].includes(request_type)) {
      conditions.push('r.request_type = ?');
      params.push(request_type);
    }

    if (history_filter === 'Returned') {
      conditions.push("r.status IN ('Returned', 'Issued')");
    } else if (history_filter === 'Not Yet Returned') {
      conditions.push("r.status IN ('Released', 'Overdue')");
    } else if (history_filter === 'Overdue') {
      conditions.push("r.status = 'Overdue'");
    }

    const rows = await db.all(
      `SELECT r.*,
              i.name AS item_name, i.category AS item_category, i.unit AS item_unit, i.serial_number,
              l.name AS lab_name, l.code AS lab_code, l.building AS lab_building, l.room AS lab_room,
              l.operating_open, l.operating_close, l.return_buffer_minutes, l.pickup_grace_minutes
       FROM borrow_requests r
       JOIN inventory_items i ON i.id = r.item_id
       JOIN laboratories l ON l.id = r.lab_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY r.created_at DESC`,
      ...params
    );

    return res.json({ requests: rows });
  })
);

// Student: Submit Schedule-Based Equipment Borrow OR Schedule-Free Consumable Request
router.post(
  '/',
  authenticate,
  requireRole('student'),
  asyncHandler(async (req, res) => {
    await sweepAutomaticStatuses();

    const {
      item_id,
      quantity,
      session_id = null,
      window_start = null,
      window_end = null,
      purpose,
      is_group_request = false,
      group_section = '',
      group_subject = '',
    } = req.body;

    const qty = Number(quantity);
    if (!item_id || !qty || qty <= 0) {
      return res.status(400).json({ error: 'Valid item and quantity are required.' });
    }
    if (!purpose || !String(purpose).trim()) {
      return res.status(400).json({ error: 'Please enter the laboratory activity or purpose.' });
    }

    const item = await db.get(
      `SELECT i.*, l.name AS lab_name, l.department AS lab_department, l.operating_open, l.operating_close,
              l.return_buffer_minutes, l.pickup_window_before_minutes,
              l.pickup_grace_minutes, l.max_qty_per_request
       FROM inventory_items i
       JOIN laboratories l ON l.id = i.lab_id
       WHERE i.id = ? AND i.is_active = 1`,
      Number(item_id)
    );

    if (!item) return res.status(404).json({ error: 'Selected item was not found or is inactive.' });

    // Enforce College / Department scoping based on student's registered course/program
    if (!studentCanAccessLab(req.user, item)) {
      const studentCollege = req.user.department || getStudentCollegeFromProgram(req.user.program_section);
      return res.status(403).json({
        error: `Access restricted: As a ${req.user.program_section} (${studentCollege}) student, you can only borrow from laboratories under ${studentCollege}. ${item.lab_name} belongs to ${item.lab_department}.`,
      });
    }
    if (item.condition === 'Unavailable') {
      return res.status(400).json({ error: 'This item is currently unavailable (under repair/maintenance).' });
    }
    const effectiveMaxQty = getEffectiveMaxQty(item);
    if (qty > effectiveMaxQty) {
      return res.status(400).json({
        error: `Maximum allowed quantity for ${item.name} is ${effectiveMaxQty} ${item.unit} per request.`,
      });
    }

    let linkedSession = null;
    let sessionLabel = '';
    const studentSectionNorm = String(req.user.program_section || '').trim().toLowerCase();
    if (session_id) {
      linkedSession = await db.get(
        'SELECT * FROM lab_sessions WHERE id = ? AND lab_id = ? AND is_active = 1',
        Number(session_id),
        item.lab_id
      );
      if (!linkedSession) {
        return res.status(400).json({ error: 'Selected laboratory session was not found.' });
      }
      if (String(linkedSession.section || '').trim().toLowerCase() !== studentSectionNorm) {
        return res.status(403).json({
          error: `Access restricted: This class schedule is for ${linkedSession.section}. You can only borrow under your registered section (${req.user.program_section}).`,
        });
      }
      sessionLabel = `${linkedSession.subject} • ${linkedSession.section} (${linkedSession.day_of_week} ${linkedSession.start_time}–${linkedSession.end_time})`;
    }

    let wStartIso = null;
    let wEndIso = null;
    let pickupOpensIso = null;
    let returnDeadlineIso = null;

    if (item.item_type === 'equipment') {
      // Students may ONLY borrow equipment during their own section's posted class schedule!
      if (!linkedSession) {
        return res.status(400).json({
          error: `You can only borrow equipment during a scheduled class time posted by your instructor for ${req.user.program_section}.`,
        });
      }
      if (!window_start || !window_end) {
        return res.status(400).json({
          error: 'Please select your scheduled class session date and time.',
        });
      }

      const startD = new Date(window_start);
      const endD = new Date(window_end);
      const check = isWithinOperatingHours(
        startD.toISOString(),
        endD.toISOString(),
        item.operating_open,
        item.operating_close,
        item.return_buffer_minutes
      );
      if (!check.valid) {
        return res.status(400).json({ error: check.error });
      }

      wStartIso = startD.toISOString();
      wEndIso = endD.toISOString();
      const bufferMs = Number(item.return_buffer_minutes ?? 15) * 60 * 1000;

      returnDeadlineIso = new Date(endD.getTime() + bufferMs).toISOString();
      // Clamp pickup window so it NEVER opens before the lab's opening time
      pickupOpensIso = computeClampedPickupOpensIso(
        wStartIso,
        item.pickup_window_before_minutes ?? 15,
        item.operating_open
      );

      if (!sessionLabel) {
        sessionLabel = `Individual / Practice (${startD.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}–${endD.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`;
      }

      // Real DB time-overlap availability check!
      const avail = await getTimeWindowAvailability(item.id, wStartIso, returnDeadlineIso);
      if (qty > avail.available_for_window) {
        return res.status(400).json({
          error: `Only ${avail.available_for_window} of ${avail.capacity} ${item.unit} available during that time window (${avail.reserved_in_window} already reserved in overlapping sessions).`,
        });
      }
    } else {
      // Consumables: NO schedule & NO return required! Optionally linked to a session for reporting.
      if (qty > Number(item.available_qty)) {
        return res.status(400).json({
          error: `Requested quantity (${qty}) exceeds available stock (${item.available_qty} ${item.unit}).`,
        });
      }
      if (!sessionLabel) {
        sessionLabel = 'General Supply Request (No Session)';
      }
    }

    const requestCode = generateCode('REQ');
    const effectiveGroupSec = is_group_request
      ? String(group_section || linkedSession?.section || req.user.program_section || '').trim()
      : linkedSession?.section || '';
    const effectiveGroupSubj = is_group_request
      ? String(group_subject || linkedSession?.subject || '').trim()
      : linkedSession?.subject || '';

    const info = await db.run(
      `INSERT INTO borrow_requests (
        request_code, lab_id, item_id, student_id_fk, request_type, quantity,
        purpose, is_group_request, group_section, group_subject,
        session_id, session_label, window_start, window_end, pickup_opens_at,
        scheduled_pickup, return_deadline_at, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending')`,
      requestCode,
      item.lab_id,
      item.id,
      req.user.id,
      item.item_type,
      qty,
      String(purpose).trim(),
      is_group_request ? 1 : 0,
      effectiveGroupSec,
      effectiveGroupSubj,
      linkedSession ? linkedSession.id : null,
      sessionLabel,
      wStartIso,
      wEndIso,
      pickupOpensIso,
      wStartIso || new Date().toISOString(),
      returnDeadlineIso
    );

    await notifyLabInstructors(item.lab_id, {
      title: item.item_type === 'equipment' ? 'New Equipment Borrow Request' : 'New Consumable Supply Request',
      message: `${req.user.full_name} (${req.user.student_id}) requested ${qty} ${item.unit} of ${item.name} (${requestCode}) — ${sessionLabel}.`,
      category: 'request',
      link: '/instructor/requests',
    });

    await logAudit({
      labId: item.lab_id,
      user: req.user,
      action: 'CREATE_BORROW_REQUEST',
      entityType: 'borrow_request',
      entityId: requestCode,
      details: `Requested ${qty} ${item.unit} of ${item.name} (${item.item_type}) for ${sessionLabel}.`,
    });

    const created = await db.get('SELECT * FROM borrow_requests WHERE id = ?', Number(info.lastInsertRowid));
    return res.status(201).json({
      message: `Request ${requestCode} submitted and queued for Lab In-charge approval.`,
      request: created,
    });
  })
);

// Student: Cancel a Pending request
router.post(
  '/:id/cancel',
  authenticate,
  requireRole('student'),
  asyncHandler(async (req, res) => {
    const reqId = Number(req.params.id);
    const existing = await db.get(
      'SELECT * FROM borrow_requests WHERE id = ? AND student_id_fk = ?',
      reqId,
      req.user.id
    );

    if (!existing) return res.status(404).json({ error: 'Request not found.' });
    if (existing.status !== 'Pending') {
      return res.status(400).json({ error: `Cannot cancel request because its status is already ${existing.status}.` });
    }

    await db.run(
      `UPDATE borrow_requests SET status = 'Cancelled', updated_at = datetime('now'), version = version + 1 WHERE id = ? AND status = 'Pending'`,
      reqId
    );

    await logAudit({
      labId: existing.lab_id,
      user: req.user,
      action: 'CANCEL_REQUEST',
      entityType: 'borrow_request',
      entityId: existing.request_code,
      details: 'Student cancelled pending request.',
    });

    return res.json({ message: `Request ${existing.request_code} cancelled.` });
  })
);

// Instructor: Request queue for assigned labs (FCFS + live time-slot availability)
router.get(
  '/queue',
  authenticate,
  requireRole('instructor'),
  asyncHandler(async (req, res) => {
    await sweepAutomaticStatuses();

    const labIds = await getInstructorLabIds(req.user.id);
    if (labIds.length === 0) return res.json({ requests: [] });

    const { lab_id, status = 'Pending', request_type, search } = req.query;
    const conditions = [`r.lab_id IN (${labIds.map(() => '?').join(',')})`];
    const params = [...labIds];

    if (lab_id && Number(lab_id) > 0) {
      conditions.push('r.lab_id = ?');
      params.push(Number(lab_id));
    }
    if (status && status !== 'all') {
      conditions.push('r.status = ?');
      params.push(status);
    } else if (status === 'all') {
      // Queue view excludes Approved/Released/Overdue/Issued/Returned which live in Returns & Breakage
      conditions.push("r.status IN ('Pending', 'Rejected', 'Unreleased', 'Expired', 'Cancelled')");
    }
    if (request_type && ['equipment', 'consumable'].includes(request_type)) {
      conditions.push('r.request_type = ?');
      params.push(request_type);
    }
    if (search && String(search).trim()) {
      const q = `%${String(search).trim()}%`;
      conditions.push('(r.request_code LIKE ? OR u.full_name LIKE ? OR u.student_id LIKE ? OR i.name LIKE ? OR r.session_label LIKE ?)');
      params.push(q, q, q, q, q);
    }

    const rows = await db.all(
      `SELECT r.*,
              i.name AS item_name, i.unit AS item_unit, i.available_qty AS item_available_qty, i.total_qty AS item_total_qty, i.serial_number,
              l.name AS lab_name, l.code AS lab_code, l.pickup_grace_minutes, l.return_buffer_minutes,
              u.full_name AS student_name, u.student_id AS student_code, u.email AS student_email,
              u.program_section, u.warning_count AS student_warning_count, u.eligibility_status AS student_eligibility
       FROM borrow_requests r
       JOIN inventory_items i ON i.id = r.item_id
       JOIN laboratories l ON l.id = r.lab_id
       JOIN users u ON u.id = r.student_id_fk
       WHERE ${conditions.join(' AND ')}
       ORDER BY
         CASE WHEN r.status = 'Pending' THEN 0 WHEN r.status = 'Approved' THEN 1 WHEN r.status = 'Overdue' THEN 2 WHEN r.status = 'Released' THEN 3 ELSE 4 END,
         r.created_at ASC`,
      ...params
    );

    const enriched = await Promise.all(
      rows.map(async (r) => {
        const slotAvail =
          r.request_type === 'equipment' && r.window_start && r.window_end
            ? await getTimeWindowAvailability(r.item_id, r.window_start, r.return_deadline_at || r.window_end, r.id)
            : null;

        if (r.status !== 'Pending') {
          return {
            ...r,
            slot_available_qty: slotAvail ? slotAvail.available_for_window : r.item_available_qty,
            earlier_pending_count: 0,
            earlier_request_codes: [],
          };
        }

        const earlier = await db.all(
          `SELECT br.request_code, u.full_name AS student_name
           FROM borrow_requests br
           JOIN users u ON u.id = br.student_id_fk
           WHERE br.item_id = ? AND br.status = 'Pending' AND br.created_at < ? AND br.id != ?
           ORDER BY br.created_at ASC`,
          r.item_id,
          r.created_at,
          r.id
        );

        return {
          ...r,
          slot_available_qty: slotAvail ? slotAvail.available_for_window : r.item_available_qty,
          earlier_pending_count: earlier.length,
          earlier_request_codes: earlier.map((e) => `${e.request_code} (${e.student_name})`),
        };
      })
    );

    return res.json({ requests: enriched });
  })
);

// Instructor: Approve Request
// - Equipment: Reserves time slot (verifies overlapping DB capacity) and sets pickup grace expiry
// - Consumables: Rule 6 — Immediately issues & permanently deducts stock upon approval!
router.post(
  '/:id/approve',
  authenticate,
  requireRole('instructor'),
  asyncHandler(async (req, res) => {
    await sweepAutomaticStatuses();

    const reqId = Number(req.params.id);
    const expectedVersion = req.body.version !== undefined ? Number(req.body.version) : null;

    try {
      const result = await runTransaction(async () => {
        const request = await db.get(
          `SELECT r.*, i.name AS item_name, i.available_qty, i.total_qty, i.unit,
                  l.name AS lab_name, l.pickup_grace_minutes
           FROM borrow_requests r
           JOIN inventory_items i ON i.id = r.item_id
           JOIN laboratories l ON l.id = r.lab_id
           WHERE r.id = ?`,
          reqId
        );

        if (!request) return { error: 'Request not found.', status: 404 };
        if (!(await getInstructorMembership(req.user.id, request.lab_id))) {
          return { error: 'You are not assigned to this laboratory.', status: 403 };
        }
        if (request.status !== 'Pending' || (expectedVersion !== null && Number(request.version) !== expectedVersion)) {
          const who = request.handled_by_name ? `Handled by ${request.handled_by_name}` : 'Already updated';
          return { error: `Conflict: Request ${request.request_code} is already ${request.status} (${who}).`, status: 409 };
        }

        if (request.request_type === 'consumable') {
          // Consumable Rule 6: No schedule/return — stock is issued & deducted directly on approval!
          if (Number(request.available_qty) < Number(request.quantity)) {
            return {
              error: `Insufficient consumable stock (${request.available_qty} ${request.unit}) to issue ${request.quantity} ${request.unit}.`,
              status: 400,
            };
          }

          const upd = await db.run(
            `UPDATE borrow_requests
             SET status = 'Issued',
                 handled_by = ?,
                 handled_by_name = ?,
                 handled_at = datetime('now'),
                 updated_at = datetime('now'),
                 version = version + 1
             WHERE id = ? AND status = 'Pending' AND version = ?`,
            req.user.id,
            req.user.full_name,
            reqId,
            request.version
          );

          if (upd.changes === 0) return { error: 'Another instructor already handled this request.', status: 409 };

          const prevAvail = Number(request.available_qty);
          const newAvail = Math.max(0, prevAvail - Number(request.quantity));
          const newTotal = Math.max(0, Number(request.total_qty) - Number(request.quantity));

          await db.run(
            `UPDATE inventory_items SET available_qty = ?, total_qty = ?, updated_at = datetime('now') WHERE id = ?`,
            newAvail,
            newTotal,
            request.item_id
          );

          await db.run(
            `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, reference_id, performed_by)
             VALUES (?, ?, 'Issued', ?, ?, ?, ?, ?, ?)`,
            request.item_id,
            request.lab_id,
            -Number(request.quantity),
            prevAvail,
            newAvail,
            `Consumable approved & issued (${request.session_label || 'General'})`,
            request.request_code,
            req.user.id
          );

          await createNotification({
            userId: request.student_id_fk,
            title: 'Consumable Request Approved & Issued',
            message: `Your request ${request.request_code} for ${request.quantity} ${request.unit} of ${request.item_name} (${request.lab_name}) was approved and issued by ${req.user.full_name}.`,
            category: 'pickup',
            link: '/student/requests',
          });

          await logAudit({
            labId: request.lab_id,
            user: req.user,
            action: 'APPROVE_AND_ISSUE_CONSUMABLE',
            entityType: 'borrow_request',
            entityId: request.request_code,
            details: `Approved & permanently issued ${request.quantity} ${request.unit} of ${request.item_name} (${request.session_label}).`,
          });

          return { ok: true, isConsumable: true, requestCode: request.request_code };
        }

        // Equipment: Verify overlapping time-window availability in real DB!
        const avail = await getTimeWindowAvailability(
          request.item_id,
          request.window_start,
          request.return_deadline_at || request.window_end,
          request.id
        );

        if (Number(request.quantity) > avail.available_for_window) {
          return {
            error: `Only ${avail.available_for_window} of ${avail.capacity} ${request.unit} available in this time window (${avail.reserved_in_window} reserved in overlapping sessions).`,
            status: 400,
          };
        }

        const startMs = request.window_start ? new Date(request.window_start).getTime() : Date.now();
        const baseTime = Math.max(Date.now(), startMs);
        const pickupExpiresAt = new Date(baseTime + Number(request.pickup_grace_minutes || 10) * 60 * 1000).toISOString();

        const updateRes = await db.run(
          `UPDATE borrow_requests
           SET status = 'Approved',
               pickup_expires_at = ?,
               handled_by = ?,
               handled_by_name = ?,
               handled_at = datetime('now'),
               updated_at = datetime('now'),
               version = version + 1
           WHERE id = ? AND status = 'Pending' AND version = ?`,
          pickupExpiresAt,
          req.user.id,
          req.user.full_name,
          reqId,
          request.version
        );

        if (updateRes.changes === 0) return { error: 'Another instructor already processed this request.', status: 409 };

        await db.run(
          `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, reference_id, performed_by)
           VALUES (?, ?, 'Reserved', ?, ?, ?, ?, ?, ?)`,
          request.item_id,
          request.lab_id,
          -Number(request.quantity),
          avail.available_for_window,
          Math.max(0, avail.available_for_window - Number(request.quantity)),
          `Reserved for ${request.session_label || 'scheduled window'}`,
          request.request_code,
          req.user.id
        );

        await createNotification({
          userId: request.student_id_fk,
          title: 'Equipment Reserved — Ready for Session Pickup',
          message: `Your request ${request.request_code} for ${request.quantity} ${request.unit} of ${request.item_name} (${request.lab_name}) was approved by ${req.user.full_name}. Present your CHMSU Student ID before ${new Date(
            pickupExpiresAt
          ).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`,
          category: 'pickup',
          link: '/student/requests',
        });

        await logAudit({
          labId: request.lab_id,
          user: req.user,
          action: 'APPROVE_REQUEST',
          entityType: 'borrow_request',
          entityId: request.request_code,
          details: `Approved and reserved ${request.quantity} ${request.unit} of ${request.item_name} for ${request.session_label}.`,
        });

        return { ok: true, isConsumable: false, requestCode: request.request_code, pickupExpiresAt };
      });

      if (result.error) return res.status(result.status).json({ error: result.error });
      return res.json({
        message: result.isConsumable
          ? `Consumable request ${result.requestCode} approved and stock permanently issued.`
          : `Equipment request ${result.requestCode} approved and time slot reserved.`,
        pickup_expires_at: result.pickupExpiresAt || null,
      });
    } catch (err) {
      console.error('Approve error:', err);
      return res.status(500).json({ error: 'Failed to approve request.' });
    }
  })
);

// Instructor: Reject request
router.post(
  '/:id/reject',
  authenticate,
  requireRole('instructor'),
  asyncHandler(async (req, res) => {
    const reqId = Number(req.params.id);
    const reason = String(req.body.reason || '').trim();
    const expectedVersion = req.body.version !== undefined ? Number(req.body.version) : null;

    if (!reason) return res.status(400).json({ error: 'A rejection reason is required.' });

    const result = await runTransaction(async () => {
      const request = await db.get(
        `SELECT r.*, i.name AS item_name, l.name AS lab_name
         FROM borrow_requests r
         JOIN inventory_items i ON i.id = r.item_id
         JOIN laboratories l ON l.id = r.lab_id
         WHERE r.id = ?`,
        reqId
      );

      if (!request) return { error: 'Request not found.', status: 404 };
      if (!(await getInstructorMembership(req.user.id, request.lab_id))) {
        return { error: 'Not authorized for this laboratory.', status: 403 };
      }
      if (request.status !== 'Pending' || (expectedVersion !== null && Number(request.version) !== expectedVersion)) {
        const who = request.handled_by_name ? `Handled by ${request.handled_by_name}` : 'Already updated';
        return { error: `Conflict: Request ${request.request_code} is already ${request.status} (${who}).`, status: 409 };
      }

      const upd = await db.run(
        `UPDATE borrow_requests
         SET status = 'Rejected',
             rejection_reason = ?,
             handled_by = ?,
             handled_by_name = ?,
             handled_at = datetime('now'),
             updated_at = datetime('now'),
             version = version + 1
         WHERE id = ? AND status = 'Pending' AND version = ?`,
        reason,
        req.user.id,
        req.user.full_name,
        reqId,
        request.version
      );

      if (upd.changes === 0) return { error: 'Another instructor already handled this request.', status: 409 };

      await createNotification({
        userId: request.student_id_fk,
        title: 'Request Rejected',
        message: `Your request ${request.request_code} for ${request.item_name} (${request.lab_name}) was rejected by ${req.user.full_name}. Reason: ${reason}`,
        category: 'request',
        link: '/student/requests',
      });

      await logAudit({
        labId: request.lab_id,
        user: req.user,
        action: 'REJECT_REQUEST',
        entityType: 'borrow_request',
        entityId: request.request_code,
        details: `Rejected request for ${request.item_name}. Reason: ${reason}`,
      });

      return { ok: true, requestCode: request.request_code };
    });

    if (result.error) return res.status(result.status).json({ error: result.error });
    return res.json({ message: `Request ${result.requestCode} rejected.` });
  })
);

// Instructor: Release Equipment (requires physical Student ID verification)
router.post(
  '/:id/release',
  authenticate,
  requireRole('instructor'),
  asyncHandler(async (req, res) => {
    await sweepAutomaticStatuses();

    const reqId = Number(req.params.id);
    const { student_id_verified, release_notes = '', version } = req.body;
    const expectedVersion = version !== undefined ? Number(version) : null;

    if (!student_id_verified) {
      return res.status(400).json({
        error: "You must physically inspect and confirm the student's CHMSU Student ID before releasing items.",
      });
    }

    const result = await runTransaction(async () => {
      const request = await db.get(
        `SELECT r.*, i.name AS item_name, i.available_qty, i.unit, l.name AS lab_name
         FROM borrow_requests r
         JOIN inventory_items i ON i.id = r.item_id
         JOIN laboratories l ON l.id = r.lab_id
         WHERE r.id = ?`,
        reqId
      );

      if (!request) return { error: 'Request not found.', status: 404 };
      if (!(await getInstructorMembership(req.user.id, request.lab_id))) {
        return { error: 'Not authorized for this laboratory.', status: 403 };
      }
      if (request.status !== 'Approved' || (expectedVersion !== null && Number(request.version) !== expectedVersion)) {
        const who = request.handled_by_name ? `Handled by ${request.handled_by_name}` : 'Already updated';
        return { error: `Conflict: Request ${request.request_code} cannot be released (Status: ${request.status}, ${who}).`, status: 409 };
      }

      const upd = await db.run(
        `UPDATE borrow_requests
         SET status = 'Released',
             student_id_verified = 1,
             release_notes = ?,
             handled_by = ?,
             handled_by_name = ?,
             handled_at = datetime('now'),
             updated_at = datetime('now'),
             version = version + 1
         WHERE id = ? AND status = 'Approved' AND version = ?`,
        String(release_notes).trim(),
        req.user.id,
        req.user.full_name,
        reqId,
        request.version
      );

      if (upd.changes === 0) return { error: 'Another instructor already processed this release.', status: 409 };

      await syncEquipmentLiveAvailability(request.item_id);
      const afterItem = await db.get('SELECT available_qty FROM inventory_items WHERE id = ?', request.item_id);

      await db.run(
        `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, reference_id, performed_by)
         VALUES (?, ?, 'Released', ?, ?, ?, 'Equipment released to student (ID verified)', ?, ?)`,
        request.item_id,
        request.lab_id,
        -Number(request.quantity),
        Number(request.available_qty),
        Number(afterItem.available_qty),
        request.request_code,
        req.user.id
      );

      await createNotification({
        userId: request.student_id_fk,
        title: 'Equipment Released',
        message: `${request.quantity} ${request.unit} of ${request.item_name} (${request.request_code}) was released to you by ${req.user.full_name}. Return by: ${new Date(
          request.return_deadline_at
        ).toLocaleString()}.`,
        category: 'pickup',
        link: '/student/history',
      });

      await logAudit({
        labId: request.lab_id,
        user: req.user,
        action: 'RELEASE_EQUIPMENT',
        entityType: 'borrow_request',
        entityId: request.request_code,
        details: `Released ${request.quantity} ${request.unit} of ${request.item_name} (Student ID confirmed).`,
      });

      return { ok: true, requestCode: request.request_code };
    });

    if (result.error) return res.status(result.status).json({ error: result.error });
    return res.json({ message: `Equipment for ${result.requestCode} released to student.` });
  })
);

// Instructor: Unrelease an Approved reservation (frees the time slot immediately!)
router.post(
  '/:id/unrelease',
  authenticate,
  requireRole('instructor'),
  asyncHandler(async (req, res) => {
    const reqId = Number(req.params.id);
    const reason = String(req.body.reason || 'Student did not claim item').trim();
    const expectedVersion = req.body.version !== undefined ? Number(req.body.version) : null;

    const result = await runTransaction(async () => {
      const request = await db.get(
        `SELECT r.*, i.name AS item_name, i.available_qty, i.unit
         FROM borrow_requests r
         JOIN inventory_items i ON i.id = r.item_id
         WHERE r.id = ?`,
        reqId
      );

      if (!request) return { error: 'Request not found.', status: 404 };
      if (!(await getInstructorMembership(req.user.id, request.lab_id))) {
        return { error: 'Not authorized for this laboratory.', status: 403 };
      }
      if (request.status !== 'Approved' || (expectedVersion !== null && Number(request.version) !== expectedVersion)) {
        return { error: `Request ${request.request_code} is no longer Approved (Status: ${request.status}).`, status: 409 };
      }

      const upd = await db.run(
        `UPDATE borrow_requests
         SET status = 'Unreleased',
             rejection_reason = ?,
             handled_by = ?,
             handled_by_name = ?,
             handled_at = datetime('now'),
             updated_at = datetime('now'),
             version = version + 1
         WHERE id = ? AND status = 'Approved' AND version = ?`,
        reason,
        req.user.id,
        req.user.full_name,
        reqId,
        request.version
      );

      if (upd.changes === 0) return { error: 'Already updated by another instructor.', status: 409 };

      await syncEquipmentLiveAvailability(request.item_id);

      await db.run(
        `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, reference_id, performed_by)
         VALUES (?, ?, 'Unreserved', ?, ?, ?, ?, ?, ?)`,
        request.item_id,
        request.lab_id,
        Number(request.quantity),
        Number(request.available_qty),
        Number(request.available_qty),
        `Unreleased: ${reason}`,
        request.request_code,
        req.user.id
      );

      await createNotification({
        userId: request.student_id_fk,
        title: 'Reservation Marked Unreleased',
        message: `Your reservation ${request.request_code} (${request.item_name}) was marked Unreleased by ${req.user.full_name}. Reason: ${reason}`,
        category: 'pickup',
        link: '/student/requests',
      });

      await logAudit({
        labId: request.lab_id,
        user: req.user,
        action: 'UNRELEASE_REQUEST',
        entityType: 'borrow_request',
        entityId: request.request_code,
        details: `Marked Unreleased and freed reserved time slot for ${request.quantity} ${request.unit} of ${request.item_name}.`,
      });

      return { ok: true, requestCode: request.request_code };
    });

    if (result.error) return res.status(result.status).json({ error: result.error });
    return res.json({ message: `Request ${result.requestCode} marked Unreleased and time slot freed.` });
  })
);

module.exports = router;
