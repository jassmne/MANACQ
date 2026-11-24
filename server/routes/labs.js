const express = require('express');
const { db, runTransaction } = require('../db');
const { authenticate, requireRole, requireLabAccess, requirePrimaryLab } = require('../middleware/auth');
const { logAudit, createNotification, notifyLabInstructors, timeToMinutes, minutesToHHMM } = require('../utils/helpers');

const router = express.Router();

const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function enrichLabs(labs, user) {
  return labs.map((lab) => {
    const members = db
      .prepare(
        `SELECT m.id, m.instructor_id, m.role, m.status, u.full_name, u.email, u.employee_id, u.department
         FROM lab_memberships m
         JOIN users u ON u.id = m.instructor_id
         WHERE m.lab_id = ? AND m.status = 'active'
         ORDER BY CASE WHEN m.role = 'primary' THEN 0 ELSE 1 END, u.full_name ASC`
      )
      .all(lab.id);

    const sessions = db
      .prepare(
        `SELECT s.*, u.full_name AS instructor_name
         FROM lab_sessions s
         LEFT JOIN users u ON u.id = s.instructor_id
         WHERE s.lab_id = ? AND s.is_active = 1
         ORDER BY CASE s.day_of_week
           WHEN 'Monday' THEN 1 WHEN 'Tuesday' THEN 2 WHEN 'Wednesday' THEN 3
           WHEN 'Thursday' THEN 4 WHEN 'Friday' THEN 5 WHEN 'Saturday' THEN 6 ELSE 7 END,
           s.start_time ASC`
      )
      .all(lab.id);

    const itemCount = db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN item_type = 'equipment' AND (total_qty - unavailable_qty) > 0 THEN 1
                         WHEN item_type = 'consumable' AND available_qty > 0 THEN 1 ELSE 0 END) AS available
         FROM inventory_items WHERE lab_id = ? AND is_active = 1`
      )
      .get(lab.id);

    let myMembership = null;
    let pendingJoinCount = 0;

    if (user.role === 'instructor') {
      myMembership =
        db
          .prepare(`SELECT id, role, status, request_note FROM lab_memberships WHERE lab_id = ? AND instructor_id = ?`)
          .get(lab.id, user.id) || null;

      if (myMembership && myMembership.role === 'primary' && myMembership.status === 'active') {
        const pj = db
          .prepare(`SELECT COUNT(*) AS cnt FROM lab_memberships WHERE lab_id = ? AND status = 'pending'`)
          .get(lab.id);
        pendingJoinCount = Number(pj?.cnt || 0);
      }
    }

    return {
      ...lab,
      in_charges: members,
      primary_in_charge: members.find((m) => m.role === 'primary') || null,
      sessions,
      active_item_count: Number(itemCount?.total || 0),
      available_item_count: Number(itemCount?.available || 0),
      my_membership: myMembership,
      pending_join_count: pendingJoinCount,
    };
  });
}

router.get('/', authenticate, (req, res) => {
  const assignedOnly = req.query.assigned === 'true';

  let labs;
  if (req.user.role === 'instructor' && assignedOnly) {
    labs = db
      .prepare(
        `SELECT l.*
         FROM laboratories l
         JOIN lab_memberships m ON m.lab_id = l.id
         WHERE m.instructor_id = ? AND m.status = 'active'
         ORDER BY l.name ASC`
      )
      .all(req.user.id);
  } else {
    labs = db.prepare(`SELECT * FROM laboratories ORDER BY name ASC`).all();
  }

  return res.json({ labs: enrichLabs(labs, req.user) });
});

router.post('/', authenticate, requireRole('instructor'), (req, res) => {
  try {
    const {
      name,
      code,
      building,
      room,
      lab_type,
      description = '',
      operating_open = '07:00',
      operating_close = '21:00',
      return_buffer_minutes = 15,
      pickup_window_before_minutes = 15,
      pickup_grace_minutes = 10,
      max_qty_per_request = 10,
      warning_policy_note,
    } = req.body;

    if (!name || !code || !building || !room || !lab_type) {
      return res.status(400).json({ error: 'Name, lab code, building, room, and lab type are required.' });
    }
    if (timeToMinutes(operating_close) <= timeToMinutes(operating_open)) {
      return res.status(400).json({ error: 'Closing time must be later than opening time.' });
    }

    const cleanCode = String(code).trim().toUpperCase();
    const exists = db.prepare('SELECT id FROM laboratories WHERE upper(code) = ?').get(cleanCode);
    if (exists) {
      return res.status(409).json({ error: `Laboratory code ${cleanCode} already exists.` });
    }

    const labId = runTransaction(() => {
      const info = db
        .prepare(
          `INSERT INTO laboratories (
            name, code, building, room, lab_type, description,
            operating_open, operating_close, return_buffer_minutes,
            pickup_window_before_minutes, pickup_grace_minutes, max_qty_per_request,
            warning_policy_note, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, 'School-wide policy applies across all CHMSU laboratories: 3 active warnings = Temporarily Restricted; 5 active warnings = Banned.'), ?)`
        )
        .run(
          name.trim(),
          cleanCode,
          building.trim(),
          room.trim(),
          lab_type.trim(),
          description.trim(),
          operating_open,
          operating_close,
          Number(return_buffer_minutes) || 15,
          Number(pickup_window_before_minutes) || 15,
          Number(pickup_grace_minutes) || 10,
          Number(max_qty_per_request) || 10,
          warning_policy_note || null,
          req.user.id
        );

      const newLabId = Number(info.lastInsertRowid);

      db.prepare(
        `INSERT INTO lab_memberships (lab_id, instructor_id, role, status, approved_by)
         VALUES (?, ?, 'primary', 'active', ?)`
      ).run(newLabId, req.user.id, req.user.id);

      logAudit({
        labId: newLabId,
        user: req.user,
        action: 'CREATE_LABORATORY',
        entityType: 'laboratory',
        entityId: cleanCode,
        details: `Created ${name.trim()} (${cleanCode}), Operating Hours ${operating_open}-${operating_close}, as Primary In-charge.`,
      });

      return newLabId;
    });

    const lab = db.prepare('SELECT * FROM laboratories WHERE id = ?').get(labId);
    return res.status(201).json({
      message: 'Laboratory created! You are now the Primary In-charge.',
      lab: enrichLabs([lab], req.user)[0],
    });
  } catch (err) {
    console.error('Create lab error:', err);
    return res.status(500).json({ error: 'Failed to create laboratory.' });
  }
});

router.put('/:labId', authenticate, requireLabAccess('labId'), (req, res) => {
  const { name, code, building, room, lab_type, description } = req.body;
  if (!name || !building || !room || !lab_type) {
    return res.status(400).json({ error: 'Name, building, room, and lab type are required.' });
  }

  const cleanCode = code ? String(code).trim().toUpperCase() : undefined;
  if (cleanCode) {
    const conflict = db
      .prepare('SELECT id FROM laboratories WHERE upper(code) = ? AND id != ?')
      .get(cleanCode, req.labId);
    if (conflict) {
      return res.status(409).json({ error: `Laboratory code ${cleanCode} is already in use.` });
    }
  }

  db.prepare(
    `UPDATE laboratories
     SET name = ?, code = COALESCE(?, code), building = ?, room = ?, lab_type = ?, description = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(name.trim(), cleanCode || null, building.trim(), room.trim(), lab_type.trim(), String(description || '').trim(), req.labId);

  logAudit({
    labId: req.labId,
    user: req.user,
    action: 'UPDATE_LABORATORY',
    entityType: 'laboratory',
    entityId: req.labId,
    details: `Updated laboratory info for ${name.trim()}.`,
  });

  const lab = db.prepare('SELECT * FROM laboratories WHERE id = ?').get(req.labId);
  return res.json({ message: 'Laboratory updated.', lab: enrichLabs([lab], req.user)[0] });
});

// Primary In-charge can remove / delete a laboratory
router.delete('/:labId', authenticate, requirePrimaryLab('labId'), (req, res) => {
  const lab = db.prepare('SELECT * FROM laboratories WHERE id = ?').get(req.labId);
  if (!lab) return res.status(404).json({ error: 'Laboratory not found.' });

  const activeOut = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM borrow_requests
       WHERE lab_id = ? AND status IN ('Released', 'Overdue')`
    )
    .get(req.labId);

  if (Number(activeOut?.cnt || 0) > 0) {
    return res.status(400).json({
      error: `Cannot remove ${lab.name} while ${activeOut.cnt} borrowed item(s) are still unreturned. Please process active returns first.`,
    });
  }

  logAudit({
    labId: null,
    user: req.user,
    action: 'DELETE_LABORATORY',
    entityType: 'laboratory',
    entityId: lab.code,
    details: `Primary In-charge ${req.user.full_name} removed laboratory ${lab.name} (${lab.code}).`,
  });

  db.prepare('DELETE FROM laboratories WHERE id = ?').run(req.labId);

  return res.json({ message: `Laboratory "${lab.name}" (${lab.code}) has been removed.` });
});

// Operating Hours & Schedule-Based Lab Settings (NO fixed 5PM return or borrowing cutoff!)
router.put('/:labId/settings', authenticate, requireLabAccess('labId'), (req, res) => {
  const {
    operating_open,
    operating_close,
    return_buffer_minutes,
    pickup_window_before_minutes,
    pickup_grace_minutes,
    max_qty_per_request,
    warning_policy_note,
  } = req.body;

  const buffer = Number(return_buffer_minutes);
  const pickupBefore = Number(pickup_window_before_minutes);
  const grace = Number(pickup_grace_minutes);
  const maxQty = Number(max_qty_per_request);

  if (!operating_open || !operating_close || timeToMinutes(operating_close) <= timeToMinutes(operating_open)) {
    return res.status(400).json({ error: 'Closing time must be later than opening time.' });
  }
  if (isNaN(buffer) || buffer < 0 || isNaN(pickupBefore) || pickupBefore < 0 || !(grace >= 1) || !(maxQty >= 1)) {
    return res.status(400).json({ error: 'Please enter valid buffer, pickup window, grace period, and max quantity.' });
  }

  db.prepare(
    `UPDATE laboratories
     SET operating_open = ?,
         operating_close = ?,
         return_buffer_minutes = ?,
         pickup_window_before_minutes = ?,
         pickup_grace_minutes = ?,
         max_qty_per_request = ?,
         warning_policy_note = ?,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    operating_open,
    operating_close,
    buffer,
    pickupBefore,
    grace,
    maxQty,
    String(warning_policy_note || '').trim(),
    req.labId
  );

  logAudit({
    labId: req.labId,
    user: req.user,
    action: 'UPDATE_LAB_SETTINGS',
    entityType: 'laboratory',
    entityId: req.labId,
    details: `Updated operating hours (${operating_open}–${operating_close}), return buffer=${buffer}m, pickup window=${pickupBefore}m before, grace=${grace}m, defaultMaxQty=${maxQty}.`,
  });

  // Check if any existing active sessions conflict with the new operating hours + return buffer
  const openM = timeToMinutes(operating_open);
  const closeM = timeToMinutes(operating_close);
  const conflictingSessions = db
    .prepare(`SELECT subject, section, day_of_week, start_time, end_time FROM lab_sessions WHERE lab_id = ? AND is_active = 1`)
    .all(req.labId)
    .filter((s) => timeToMinutes(s.start_time) < openM || timeToMinutes(s.end_time) + buffer > closeM);

  const lab = db.prepare('SELECT * FROM laboratories WHERE id = ?').get(req.labId);
  return res.json({
    message:
      conflictingSessions.length > 0
        ? `Settings saved. Warning: ${conflictingSessions.length} scheduled session(s) now extend beyond operating hours with the ${buffer}-minute return buffer.`
        : 'Laboratory operating hours & schedule settings saved.',
    conflicting_sessions: conflictingSessions,
    lab: enrichLabs([lab], req.user)[0],
  });
});

// Lab Sessions (Schedule) Management
router.get('/:labId/sessions', authenticate, (req, res) => {
  const labId = Number(req.params.labId);
  const sessions = db
    .prepare(
      `SELECT s.*, u.full_name AS instructor_name
       FROM lab_sessions s
       LEFT JOIN users u ON u.id = s.instructor_id
       WHERE s.lab_id = ? AND s.is_active = 1
       ORDER BY CASE s.day_of_week
         WHEN 'Monday' THEN 1 WHEN 'Tuesday' THEN 2 WHEN 'Wednesday' THEN 3
         WHEN 'Thursday' THEN 4 WHEN 'Friday' THEN 5 WHEN 'Saturday' THEN 6 ELSE 7 END,
         s.start_time ASC`
    )
    .all(labId);

  return res.json({ sessions });
});

router.post('/:labId/sessions', authenticate, requireLabAccess('labId'), (req, res) => {
  const { subject, section, day_of_week, start_time, end_time } = req.body;
  if (!subject || !section || !DAYS_OF_WEEK.includes(day_of_week) || !start_time || !end_time) {
    return res.status(400).json({ error: 'Subject, section, day of week, start time, and end time are required.' });
  }

  const lab = db.prepare('SELECT * FROM laboratories WHERE id = ?').get(req.labId);
  const startM = timeToMinutes(start_time);
  const endM = timeToMinutes(end_time);
  const openM = timeToMinutes(lab.operating_open);
  const closeM = timeToMinutes(lab.operating_close);
  const bufferM = Number(lab.return_buffer_minutes || 0);

  if (endM <= startM) {
    return res.status(400).json({ error: 'Session end time must be later than start time.' });
  }
  if (startM < openM) {
    return res.status(400).json({
      error: `Session start time (${start_time}) cannot be earlier than ${lab.name}'s opening time (${lab.operating_open}).`,
    });
  }
  if (endM + bufferM > closeM) {
    const latestEnd = minutesToHHMM(Math.max(openM, closeM - bufferM));
    return res.status(400).json({
      error: `Session end time (${end_time}) plus the ${bufferM}-minute return buffer (${minutesToHHMM(
        endM + bufferM
      )}) exceeds the laboratory closing time (${lab.operating_close}). Latest allowed session end time is ${latestEnd}.`,
    });
  }

  const info = db
    .prepare(
      `INSERT INTO lab_sessions (lab_id, subject, section, day_of_week, start_time, end_time, instructor_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(req.labId, subject.trim(), section.trim(), day_of_week, start_time, end_time, req.user.id);

  const pickupBefore = Number(lab.pickup_window_before_minutes || 0);
  const effectivePickupOpen = minutesToHHMM(Math.max(openM, startM - pickupBefore));
  const pickupNote =
    startM - pickupBefore < openM
      ? ` Note: Pickup window is clamped to lab opening time (${lab.operating_open}).`
      : '';

  logAudit({
    labId: req.labId,
    user: req.user,
    action: 'CREATE_LAB_SESSION',
    entityType: 'lab_session',
    entityId: info.lastInsertRowid,
    details: `Created session ${subject.trim()} (${section.trim()}) on ${day_of_week} ${start_time}–${end_time} (pickup opens ${effectivePickupOpen}).`,
  });

  const session = db.prepare('SELECT * FROM lab_sessions WHERE id = ?').get(info.lastInsertRowid);
  return res.status(201).json({ message: `Lab session added to schedule.${pickupNote}`, session });
});

router.delete('/:labId/sessions/:sessionId', authenticate, requireLabAccess('labId'), (req, res) => {
  const sessionId = Number(req.params.sessionId);
  const ses = db.prepare('SELECT * FROM lab_sessions WHERE id = ? AND lab_id = ?').get(sessionId, req.labId);
  if (!ses) return res.status(404).json({ error: 'Lab session not found.' });

  db.prepare('UPDATE lab_sessions SET is_active = 0 WHERE id = ?').run(sessionId);

  logAudit({
    labId: req.labId,
    user: req.user,
    action: 'DELETE_LAB_SESSION',
    entityType: 'lab_session',
    entityId: sessionId,
    details: `Removed session ${ses.subject} (${ses.section}) ${ses.day_of_week} ${ses.start_time}–${ses.end_time}.`,
  });

  return res.json({ message: 'Lab session removed.' });
});

// Instructor submits a join request to another laboratory
router.post('/:labId/join', authenticate, requireRole('instructor'), (req, res) => {
  const labId = Number(req.params.labId);
  const lab = db.prepare('SELECT * FROM laboratories WHERE id = ?').get(labId);
  if (!lab) return res.status(404).json({ error: 'Laboratory not found.' });

  const existing = db
    .prepare('SELECT * FROM lab_memberships WHERE lab_id = ? AND instructor_id = ?')
    .get(labId, req.user.id);

  if (existing && existing.status === 'active') {
    return res.status(400).json({ error: 'You are already an active In-charge of this laboratory.' });
  }
  if (existing && existing.status === 'pending') {
    return res.status(400).json({ error: 'You already have a pending join request for this laboratory.' });
  }

  const note = String(req.body.request_note || '').trim();
  if (existing) {
    db.prepare(
      `UPDATE lab_memberships SET status = 'pending', request_note = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(note, existing.id);
  } else {
    db.prepare(
      `INSERT INTO lab_memberships (lab_id, instructor_id, role, status, request_note)
       VALUES (?, ?, 'co_in_charge', 'pending', ?)`
    ).run(labId, req.user.id, note);
  }

  const primary = db
    .prepare(`SELECT instructor_id FROM lab_memberships WHERE lab_id = ? AND role = 'primary' AND status = 'active'`)
    .get(labId);

  if (primary) {
    createNotification({
      userId: primary.instructor_id,
      title: 'New Lab Join Request',
      message: `${req.user.full_name} (${req.user.employee_id}) requested to join ${lab.name} as Co-in-charge.`,
      category: 'lab',
      link: '/instructor/labs',
    });
  }

  logAudit({
    labId,
    user: req.user,
    action: 'REQUEST_JOIN_LAB',
    entityType: 'lab_membership',
    entityId: lab.code,
    details: `${req.user.full_name} requested to join ${lab.name}.`,
  });

  return res.status(201).json({ message: `Join request sent to the Primary In-charge of ${lab.name}.` });
});

router.get('/:labId/members', authenticate, requireLabAccess('labId'), (req, res) => {
  const members = db
    .prepare(
      `SELECT m.*, u.full_name, u.email, u.employee_id, u.department
       FROM lab_memberships m
       JOIN users u ON u.id = m.instructor_id
       WHERE m.lab_id = ? AND m.status IN ('active', 'pending')
       ORDER BY CASE WHEN m.status = 'pending' THEN 0 WHEN m.role = 'primary' THEN 1 ELSE 2 END, u.full_name ASC`
    )
    .all(req.labId);

  return res.json({ members, my_role: req.labMembership.role });
});

router.post('/:labId/members/:membershipId/decide', authenticate, requirePrimaryLab('labId'), (req, res) => {
  const membershipId = Number(req.params.membershipId);
  const decision = req.body.decision;
  if (!['approve', 'reject'].includes(decision)) {
    return res.status(400).json({ error: 'Decision must be approve or reject.' });
  }

  const membership = db
    .prepare(
      `SELECT m.*, u.full_name, u.employee_id, l.name AS lab_name
       FROM lab_memberships m
       JOIN users u ON u.id = m.instructor_id
       JOIN laboratories l ON l.id = m.lab_id
       WHERE m.id = ? AND m.lab_id = ? AND m.status = 'pending'`
    )
    .get(membershipId, req.labId);

  if (!membership) return res.status(404).json({ error: 'Pending join request not found.' });

  const newStatus = decision === 'approve' ? 'active' : 'rejected';
  db.prepare(`UPDATE lab_memberships SET status = ?, approved_by = ?, updated_at = datetime('now') WHERE id = ?`).run(
    newStatus,
    req.user.id,
    membershipId
  );

  createNotification({
    userId: membership.instructor_id,
    title: decision === 'approve' ? 'Lab Join Request Approved' : 'Lab Join Request Declined',
    message:
      decision === 'approve'
        ? `You are now an active Co-in-charge for ${membership.lab_name}.`
        : `Your join request for ${membership.lab_name} was declined by ${req.user.full_name}.`,
    category: 'lab',
    link: '/instructor/labs',
  });

  logAudit({
    labId: req.labId,
    user: req.user,
    action: decision === 'approve' ? 'APPROVE_JOIN_REQUEST' : 'REJECT_JOIN_REQUEST',
    entityType: 'lab_membership',
    entityId: membership.employee_id,
    details: `${decision === 'approve' ? 'Approved' : 'Rejected'} ${membership.full_name} for ${membership.lab_name}.`,
  });

  return res.json({
    message: decision === 'approve' ? `${membership.full_name} added as Co-in-charge.` : `Join request declined.`,
  });
});

router.delete('/:labId/members/:membershipId', authenticate, requirePrimaryLab('labId'), (req, res) => {
  const membershipId = Number(req.params.membershipId);
  const membership = db
    .prepare(
      `SELECT m.*, u.full_name, u.employee_id, l.name AS lab_name
       FROM lab_memberships m
       JOIN users u ON u.id = m.instructor_id
       JOIN laboratories l ON l.id = m.lab_id
       WHERE m.id = ? AND m.lab_id = ? AND m.status = 'active'`
    )
    .get(membershipId, req.labId);

  if (!membership) return res.status(404).json({ error: 'Active co-in-charge not found.' });
  if (membership.role === 'primary') {
    return res.status(400).json({ error: 'Cannot remove Primary In-charge. Transfer Primary role first.' });
  }

  db.prepare('DELETE FROM lab_memberships WHERE id = ?').run(membershipId);

  createNotification({
    userId: membership.instructor_id,
    title: 'Removed from Laboratory',
    message: `You were removed as Co-in-charge of ${membership.lab_name} by ${req.user.full_name}.`,
    category: 'lab',
    link: '/instructor/labs',
  });

  logAudit({
    labId: req.labId,
    user: req.user,
    action: 'REMOVE_CO_IN_CHARGE',
    entityType: 'lab_membership',
    entityId: membership.employee_id,
    details: `Removed ${membership.full_name} from ${membership.lab_name}.`,
  });

  return res.json({ message: `${membership.full_name} removed from laboratory.` });
});

router.post('/:labId/transfer-primary', authenticate, requirePrimaryLab('labId'), (req, res) => {
  const targetMembershipId = Number(req.body.membership_id);
  const target = db
    .prepare(
      `SELECT m.*, u.full_name, u.employee_id, l.name AS lab_name
       FROM lab_memberships m
       JOIN users u ON u.id = m.instructor_id
       JOIN laboratories l ON l.id = m.lab_id
       WHERE m.id = ? AND m.lab_id = ? AND m.status = 'active' AND m.role = 'co_in_charge'`
    )
    .get(targetMembershipId, req.labId);

  if (!target) return res.status(404).json({ error: 'Selected active Co-in-charge not found.' });

  runTransaction(() => {
    db.prepare(`UPDATE lab_memberships SET role = 'co_in_charge', updated_at = datetime('now') WHERE id = ?`).run(
      req.labMembership.id
    );
    db.prepare(`UPDATE lab_memberships SET role = 'primary', updated_at = datetime('now') WHERE id = ?`).run(target.id);
  });

  notifyLabInstructors(req.labId, {
    title: 'Primary In-charge Transferred',
    message: `${target.full_name} is now the Primary In-charge of ${target.lab_name} (transferred by ${req.user.full_name}).`,
    category: 'lab',
    link: '/instructor/labs',
  });

  logAudit({
    labId: req.labId,
    user: req.user,
    action: 'TRANSFER_PRIMARY_ROLE',
    entityType: 'laboratory',
    entityId: req.labId,
    details: `Transferred Primary In-charge role of ${target.lab_name} to ${target.full_name}.`,
  });

  return res.json({ message: `Primary In-charge role transferred to ${target.full_name}.` });
});

module.exports = router;
