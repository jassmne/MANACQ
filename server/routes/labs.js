const express = require('express');
const { db, runTransaction } = require('../db');
const { authenticate, requireRole, requireLabAccess } = require('../middleware/auth');
const {
  logAudit,
  timeToMinutes,
  minutesToHHMM,
  studentCanAccessLab,
  instructorCanAccessLab,
  normalizeDepartmentCollege,
} = require('../utils/helpers');

const router = express.Router();

const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function getDepartmentInstructorsForLab(lab) {
  return db
    .prepare(
      `SELECT id, id AS instructor_id, full_name, email, employee_id, department
       FROM users
       WHERE role = 'instructor' AND is_verified = 1
       ORDER BY full_name ASC`
    )
    .all()
    .filter((u) => instructorCanAccessLab({ role: 'instructor', department: u.department }, lab));
}

function enrichLabs(labs, user = null) {
  const studentSection =
    user && user.role === 'student' ? String(user.program_section || '').trim().toLowerCase() : null;

  return labs.map((lab) => {
    const members = getDepartmentInstructorsForLab(lab);

    let sessions = db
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

    if (studentSection !== null) {
      sessions = sessions.filter((s) => String(s.section || '').trim().toLowerCase() === studentSection);
    }

    const itemCount = db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN item_type = 'equipment' AND (total_qty - unavailable_qty) > 0 THEN 1
                         WHEN item_type = 'consumable' AND available_qty > 0 THEN 1 ELSE 0 END) AS available
         FROM inventory_items WHERE lab_id = ? AND is_active = 1`
      )
      .get(lab.id);

    return {
      ...lab,
      in_charges: members,
      sessions,
      active_item_count: Number(itemCount?.total || 0),
      available_item_count: Number(itemCount?.available || 0),
    };
  });
}

router.get('/', authenticate, (req, res) => {
  let labs = db.prepare(`SELECT * FROM laboratories ORDER BY name ASC`).all();

  if (req.user.role === 'student') {
    labs = labs.filter((lab) => studentCanAccessLab(req.user, lab));
  } else if (req.user.role === 'instructor') {
    labs = labs.filter((lab) => instructorCanAccessLab(req.user, lab));
  }

  return res.json({ labs: enrichLabs(labs, req.user) });
});

// Instructor: Get all teaching schedules & department labs for the Class Schedules page
router.get('/schedules/my', authenticate, requireRole('instructor'), (req, res) => {
  const deptLabs = db
    .prepare(`SELECT * FROM laboratories ORDER BY name ASC`)
    .all()
    .filter((lab) => instructorCanAccessLab(req.user, lab));

  if (deptLabs.length === 0) {
    return res.json({ labs: [], schedules: [] });
  }

  const labIds = deptLabs.map((l) => l.id);
  const placeholders = labIds.map(() => '?').join(',');
  const schedules = db
    .prepare(
      `SELECT s.*, l.name AS lab_name, l.code AS lab_code, l.building, l.room,
              u.full_name AS instructor_name
       FROM lab_sessions s
       JOIN laboratories l ON l.id = s.lab_id
       LEFT JOIN users u ON u.id = s.instructor_id
       WHERE s.lab_id IN (${placeholders}) AND s.is_active = 1
       ORDER BY CASE s.day_of_week
         WHEN 'Monday' THEN 1 WHEN 'Tuesday' THEN 2 WHEN 'Wednesday' THEN 3
         WHEN 'Thursday' THEN 4 WHEN 'Friday' THEN 5 WHEN 'Saturday' THEN 6 ELSE 7 END,
         s.start_time ASC`
    )
    .all(...labIds)
    .map((s) => ({
      ...s,
      is_mine: Number(s.instructor_id) === Number(req.user.id),
    }));

  return res.json({ labs: deptLabs, schedules });
});

// Instructor: Batch-add multiple teaching schedules at once (subjects, sections, days & times)
router.post('/schedules/bulk', authenticate, requireRole('instructor'), (req, res) => {
  const { schedules } = req.body;
  if (!Array.isArray(schedules) || schedules.length === 0) {
    return res.status(400).json({ error: 'Please add at least one teaching schedule.' });
  }

  const deptLabs = db
    .prepare(`SELECT * FROM laboratories`)
    .all()
    .filter((lab) => instructorCanAccessLab(req.user, lab));
  const labMap = new Map(deptLabs.map((l) => [Number(l.id), l]));

  if (deptLabs.length === 0) {
    return res.status(400).json({ error: `No laboratories are currently configured under ${req.user.department}.` });
  }

  const validated = [];
  for (let i = 0; i < schedules.length; i++) {
    const row = schedules[i] || {};
    const labId = Number(row.lab_id || deptLabs[0].id);
    const lab = labMap.get(labId);
    if (!lab) {
      return res.status(403).json({
        error: `Schedule #${i + 1}: Selected laboratory does not belong to ${req.user.department}.`,
      });
    }
    const subject = String(row.subject || '').trim();
    const section = String(row.section || '').trim();
    const dayOfWeek = String(row.day_of_week || '').trim();
    const startTime = String(row.start_time || '').trim();
    const endTime = String(row.end_time || '').trim();

    if (!subject || !section || !DAYS_OF_WEEK.includes(dayOfWeek) || !startTime || !endTime) {
      return res.status(400).json({
        error: `Schedule #${i + 1}: Subject, section, day of week, start time, and end time are all required.`,
      });
    }

    const startM = timeToMinutes(startTime);
    const endM = timeToMinutes(endTime);
    const openM = timeToMinutes(lab.operating_open);
    const closeM = timeToMinutes(lab.operating_close);
    const bufferM = Number(lab.return_buffer_minutes || 0);

    if (endM <= startM) {
      return res.status(400).json({ error: `Schedule #${i + 1} (${subject}): End time must be later than start time.` });
    }
    if (startM < openM) {
      return res.status(400).json({
        error: `Schedule #${i + 1} (${subject}): Start time (${startTime}) is earlier than ${lab.name}'s opening time (${lab.operating_open}).`,
      });
    }
    if (endM + bufferM > closeM) {
      const latestEnd = minutesToHHMM(Math.max(openM, closeM - bufferM));
      return res.status(400).json({
        error: `Schedule #${i + 1} (${subject}): End time (${endTime}) + ${bufferM}m return buffer exceeds ${lab.name}'s closing time (${lab.operating_close}). Latest allowed end time is ${latestEnd}.`,
      });
    }

    validated.push({ labId, lab, subject, section, dayOfWeek, startTime, endTime });
  }

  const createdIds = runTransaction(() => {
    const ids = [];
    const insertStmt = db.prepare(
      `INSERT INTO lab_sessions (lab_id, subject, section, day_of_week, start_time, end_time, instructor_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const v of validated) {
      const info = insertStmt.run(v.labId, v.subject, v.section, v.dayOfWeek, v.startTime, v.endTime, req.user.id);
      ids.push(Number(info.lastInsertRowid));
      logAudit({
        labId: v.labId,
        user: req.user,
        action: 'CREATE_LAB_SESSION',
        entityType: 'lab_session',
        entityId: Number(info.lastInsertRowid),
        details: `Added teaching schedule ${v.subject} (${v.section}) on ${v.dayOfWeek} ${v.startTime}–${v.endTime}.`,
      });
    }
    return ids;
  });

  return res.status(201).json({
    message: `Saved ${createdIds.length} teaching schedule${createdIds.length === 1 ? '' : 's'}! Students in those sections can now see and borrow during their scheduled class times.`,
    created_count: createdIds.length,
  });
});

router.post('/', authenticate, requireRole('instructor'), (req, res) => {
  try {
    const {
      name,
      code,
      building,
      room,
      lab_type,
      department = req.user.department || 'College of Arts and Sciences (CAS)',
      description = '',
      operating_open = '07:00',
      operating_close = '21:00',
      return_buffer_minutes = 15,
      pickup_window_before_minutes = 15,
      pickup_grace_minutes = 10,
      max_qty_per_request = 10,
    } = req.body;

    const targetDepartment = normalizeDepartmentCollege(req.user.department) || String(department).trim();
    if (!instructorCanAccessLab(req.user, { department: department || targetDepartment })) {
      return res.status(403).json({
        error: `Access restricted: As a ${req.user.department} instructor, you can only create laboratories under ${normalizeDepartmentCollege(req.user.department)}.`,
      });
    }

    if (!name || !code || !building || !room || !lab_type || !targetDepartment) {
      return res.status(400).json({ error: 'Name, lab code, building, room, lab type, and college/department are required.' });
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
            name, code, building, room, lab_type, department, description,
            operating_open, operating_close, return_buffer_minutes,
            pickup_window_before_minutes, pickup_grace_minutes, max_qty_per_request,
            created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          name.trim(),
          cleanCode,
          building.trim(),
          room.trim(),
          lab_type.trim(),
          targetDepartment,
          description.trim(),
          operating_open,
          operating_close,
          Number(return_buffer_minutes) || 15,
          Number(pickup_window_before_minutes) || 15,
          Number(pickup_grace_minutes) || 10,
          Number(max_qty_per_request) || 10,
          req.user.id
        );

      const newLabId = Number(info.lastInsertRowid);

      logAudit({
        labId: newLabId,
        user: req.user,
        action: 'CREATE_LABORATORY',
        entityType: 'laboratory',
        entityId: cleanCode,
        details: `Created ${name.trim()} (${cleanCode}) under ${targetDepartment}, Operating Hours ${operating_open}-${operating_close}.`,
      });

      return newLabId;
    });

    const lab = db.prepare('SELECT * FROM laboratories WHERE id = ?').get(labId);
    return res.status(201).json({
      message: `Laboratory created under ${targetDepartment}! All instructors in your department can manage it immediately.`,
      lab: enrichLabs([lab])[0],
    });
  } catch (err) {
    console.error('Create lab error:', err);
    return res.status(500).json({ error: 'Failed to create laboratory.' });
  }
});

router.put('/:labId', authenticate, requireLabAccess('labId'), (req, res) => {
  const { name, code, building, room, lab_type, department, description } = req.body;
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

  if (department && !instructorCanAccessLab(req.user, { department })) {
    return res.status(403).json({
      error: `Access restricted: You cannot reassign this laboratory outside ${normalizeDepartmentCollege(req.user.department)}.`,
    });
  }

  db.prepare(
    `UPDATE laboratories
     SET name = ?, code = COALESCE(?, code), building = ?, room = ?, lab_type = ?, department = COALESCE(?, department), description = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    name.trim(),
    cleanCode || null,
    building.trim(),
    room.trim(),
    lab_type.trim(),
    department ? normalizeDepartmentCollege(department) : null,
    String(description || '').trim(),
    req.labId
  );

  logAudit({
    labId: req.labId,
    user: req.user,
    action: 'UPDATE_LABORATORY',
    entityType: 'laboratory',
    entityId: req.labId,
    details: `Updated laboratory info for ${name.trim()}.`,
  });

  const lab = db.prepare('SELECT * FROM laboratories WHERE id = ?').get(req.labId);
  return res.json({ message: 'Laboratory updated.', lab: enrichLabs([lab])[0] });
});

// Any instructor in the lab's department can remove / delete a laboratory (if no active unreturned items)
router.delete('/:labId', authenticate, requireLabAccess('labId'), (req, res) => {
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
    details: `Instructor ${req.user.full_name} removed laboratory ${lab.name} (${lab.code}).`,
  });

  db.prepare('DELETE FROM laboratories WHERE id = ?').run(req.labId);

  return res.json({ message: `Laboratory "${lab.name}" (${lab.code}) has been removed.` });
});

// Operating Hours & Schedule-Based Lab Settings
router.put('/:labId/settings', authenticate, requireLabAccess('labId'), (req, res) => {
  const {
    operating_open,
    operating_close,
    return_buffer_minutes,
    pickup_window_before_minutes,
    pickup_grace_minutes,
    max_qty_per_request,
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
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(operating_open, operating_close, buffer, pickupBefore, grace, maxQty, req.labId);

  logAudit({
    labId: req.labId,
    user: req.user,
    action: 'UPDATE_LAB_SETTINGS',
    entityType: 'laboratory',
    entityId: req.labId,
    details: `Updated operating hours (${operating_open}–${operating_close}), return buffer=${buffer}m, pickup window=${pickupBefore}m before, grace=${grace}m, defaultMaxQty=${maxQty}.`,
  });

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
    lab: enrichLabs([lab])[0],
  });
});

// Lab Sessions (Schedule) Management
router.get('/:labId/sessions', authenticate, (req, res) => {
  const labId = Number(req.params.labId);
  const lab = db.prepare('SELECT id, department FROM laboratories WHERE id = ?').get(labId);
  if (!lab) return res.status(404).json({ error: 'Laboratory not found.' });
  if (req.user.role === 'student' && !studentCanAccessLab(req.user, lab)) {
    return res.status(403).json({ error: 'You cannot access sessions for another college laboratory.' });
  }
  if (req.user.role === 'instructor' && !instructorCanAccessLab(req.user, lab)) {
    return res.status(403).json({ error: 'You cannot access sessions for another department laboratory.' });
  }

  let sessions = db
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

  if (req.user.role === 'student') {
    const studentSection = String(req.user.program_section || '').trim().toLowerCase();
    sessions = sessions.filter((s) => String(s.section || '').trim().toLowerCase() === studentSection);
  }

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

// View all department instructors who manage this laboratory
router.get('/:labId/members', authenticate, requireLabAccess('labId'), (req, res) => {
  const lab = db.prepare('SELECT id, department FROM laboratories WHERE id = ?').get(req.labId);
  if (!lab) return res.status(404).json({ error: 'Laboratory not found.' });
  const members = getDepartmentInstructorsForLab(lab);
  return res.json({ members });
});

module.exports = router;
