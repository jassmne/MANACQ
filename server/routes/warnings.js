const express = require('express');
const { db } = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const {
  getSchoolWidePolicy,
  getInstructorLabIds,
  getInstructorMembership,
  recalculateStudentEligibility,
  recalculateAllStudentsEligibility,
  logAudit,
  createNotification,
  sweepAutomaticStatuses,
} = require('../utils/helpers');

const router = express.Router();

// Student: View ONLY their own school-wide warnings & eligibility
router.get('/my', authenticate, requireRole('student'), (req, res) => {
  sweepAutomaticStatuses();

  const freshUser = db
    .prepare('SELECT warning_count, eligibility_status, restricted_until FROM users WHERE id = ?')
    .get(req.user.id);

  const warnings = db
    .prepare(
      `SELECT w.*,
              l.name AS lab_name, l.code AS lab_code,
              iu.full_name AS issued_by_name,
              cu.full_name AS cleared_by_name,
              r.request_code
       FROM student_warnings w
       JOIN laboratories l ON l.id = w.lab_id
       LEFT JOIN users iu ON iu.id = w.issued_by
       LEFT JOIN users cu ON cu.id = w.cleared_by
       LEFT JOIN borrow_requests r ON r.id = w.request_id
       WHERE w.student_id_fk = ?
       ORDER BY w.created_at DESC`
    )
    .all(req.user.id);

  return res.json({
    warning_count: freshUser.warning_count,
    eligibility_status: freshUser.eligibility_status,
    restricted_until: freshUser.restricted_until,
    policy: getSchoolWidePolicy(),
    warnings,
  });
});

// Instructor: School-wide student warning visibility + ability to clear/adjust warnings issued by their own assigned labs
router.get('/school-wide', authenticate, requireRole('instructor'), (req, res) => {
  sweepAutomaticStatuses();

  const myLabIds = new Set(getInstructorLabIds(req.user.id));
  const { search, status } = req.query;

  const conditions = ["u.role = 'student'"];
  const params = [];

  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    conditions.push('(u.full_name LIKE ? OR u.student_id LIKE ? OR u.email LIKE ? OR u.program_section LIKE ?)');
    params.push(q, q, q, q);
  }
  if (status && status !== 'all') {
    conditions.push('u.eligibility_status = ?');
    params.push(status);
  }

  const students = db
    .prepare(
      `SELECT u.id, u.full_name, u.student_id, u.email, u.program_section,
              u.warning_count, u.eligibility_status, u.restricted_until
       FROM users u
       WHERE ${conditions.join(' AND ')}
       ORDER BY u.warning_count DESC, u.full_name ASC`
    )
    .all(...params);

  const enriched = students.map((st) => {
    const warnings = db
      .prepare(
        `SELECT w.*,
                l.name AS lab_name, l.code AS lab_code,
                iu.full_name AS issued_by_name,
                cu.full_name AS cleared_by_name,
                r.request_code
         FROM student_warnings w
         JOIN laboratories l ON l.id = w.lab_id
         LEFT JOIN users iu ON iu.id = w.issued_by
         LEFT JOIN users cu ON cu.id = w.cleared_by
         LEFT JOIN borrow_requests r ON r.id = w.request_id
         WHERE w.student_id_fk = ?
         ORDER BY w.created_at DESC`
      )
      .all(st.id)
      .map((w) => ({
        ...w,
        can_manage: myLabIds.has(w.lab_id),
      }));

    return {
      ...st,
      warnings,
    };
  });

  const isPrimaryAny = Boolean(
    db.prepare(`SELECT 1 FROM lab_memberships WHERE instructor_id = ? AND role = 'primary' AND status = 'active' LIMIT 1`).get(req.user.id)
  );

  return res.json({
    policy: getSchoolWidePolicy(),
    can_edit_policy: isPrimaryAny,
    students: enriched,
  });
});

// Primary Lab In-charge: Update School-Wide Warning Policy thresholds
router.put('/policy', authenticate, requireRole('instructor'), (req, res) => {
  const isPrimaryAny = db
    .prepare(`SELECT 1 FROM lab_memberships WHERE instructor_id = ? AND role = 'primary' AND status = 'active' LIMIT 1`)
    .get(req.user.id);

  if (!isPrimaryAny) {
    return res.status(403).json({
      error: 'Only a Primary Lab In-charge can update the school-wide warning policy.',
    });
  }

  const restriction = Number(req.body.restriction_threshold);
  const ban = Number(req.body.ban_threshold);
  const days = Number(req.body.restriction_days);

  if (!(restriction >= 1) || !(ban > restriction) || !(days >= 1)) {
    return res.status(400).json({
      error: 'Ban threshold must be greater than restriction threshold (min 1), and restriction duration must be at least 1 day.',
    });
  }

  db.prepare(`INSERT OR REPLACE INTO system_settings (key, value, updated_by, updated_at) VALUES ('warning_restriction_threshold', ?, ?, datetime('now'))`).run(
    String(restriction),
    req.user.id
  );
  db.prepare(`INSERT OR REPLACE INTO system_settings (key, value, updated_by, updated_at) VALUES ('warning_ban_threshold', ?, ?, datetime('now'))`).run(
    String(ban),
    req.user.id
  );
  db.prepare(`INSERT OR REPLACE INTO system_settings (key, value, updated_by, updated_at) VALUES ('warning_restriction_days', ?, ?, datetime('now'))`).run(
    String(days),
    req.user.id
  );

  recalculateAllStudentsEligibility();

  logAudit({
    labId: null,
    user: req.user,
    action: 'UPDATE_SCHOOL_WIDE_WARNING_POLICY',
    entityType: 'system_settings',
    entityId: 'warning_policy',
    details: `Updated school-wide warning policy: Restricted at ${restriction} warnings (${days} days), Banned at ${ban} warnings.`,
  });

  return res.json({
    message: 'School-wide warning policy updated and student eligibility recalculated.',
    policy: getSchoolWidePolicy(),
  });
});

// Instructor: Issue a warning for a student under one of their assigned labs
router.post('/', authenticate, requireRole('instructor'), (req, res) => {
  const { student_id_fk, student_id_code, lab_id, warning_type = 'Policy Violation', reason } = req.body;
  const labId = Number(lab_id);

  if (!getInstructorMembership(req.user.id, labId)) {
    return res.status(403).json({ error: 'You can only issue warnings under your assigned laboratories.' });
  }
  if (!reason || !String(reason).trim()) {
    return res.status(400).json({ error: 'Warning reason is required.' });
  }
  if (!['Overdue', 'Damage', 'Policy Violation'].includes(warning_type)) {
    return res.status(400).json({ error: 'Invalid warning type.' });
  }

  let student = null;
  if (student_id_fk) {
    student = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'student'").get(Number(student_id_fk));
  } else if (student_id_code) {
    student = db.prepare("SELECT * FROM users WHERE student_id = ? AND role = 'student'").get(String(student_id_code).trim());
  }
  if (!student) {
    return res.status(404).json({ error: 'Student not found.' });
  }

  const lab = db.prepare('SELECT name FROM laboratories WHERE id = ?').get(labId);

  const info = db
    .prepare(
      `INSERT INTO student_warnings (student_id_fk, lab_id, warning_type, reason, status, issued_by)
       VALUES (?, ?, ?, ?, 'Active', ?)`
    )
    .run(student.id, labId, warning_type, reason.trim(), req.user.id);

  const elig = recalculateStudentEligibility(student.id);

  createNotification({
    userId: student.id,
    title: 'School-Wide Laboratory Warning Issued',
    message: `${req.user.full_name} (${lab.name}) issued a ${warning_type} warning: ${reason.trim()}. School-wide active warnings: ${elig.activeCount} (${elig.status}).`,
    category: 'warning',
    link: '/student/warnings',
  });

  logAudit({
    labId,
    user: req.user,
    action: 'ISSUE_WARNING',
    entityType: 'student_warning',
    entityId: info.lastInsertRowid,
    details: `Issued ${warning_type} warning to ${student.full_name} (${student.student_id}). School-wide count: ${elig.activeCount} (${elig.status}).`,
  });

  return res.status(201).json({
    message: `Warning issued. Student now has ${elig.activeCount} school-wide active warning(s) (${elig.status}).`,
    eligibility: elig,
  });
});

// Instructor: Clear or Adjust a warning belonging to their own assigned lab
router.post('/:id/resolve', authenticate, requireRole('instructor'), (req, res) => {
  const warningId = Number(req.params.id);
  const { status = 'Cleared', clear_reason } = req.body;

  if (!['Cleared', 'Adjusted'].includes(status)) {
    return res.status(400).json({ error: 'Resolution status must be Cleared or Adjusted.' });
  }
  if (!clear_reason || !String(clear_reason).trim()) {
    return res.status(400).json({ error: 'Please provide a reason for clearing or adjusting this warning.' });
  }

  const warning = db
    .prepare(
      `SELECT w.*, l.name AS lab_name, u.full_name AS student_name, u.student_id AS student_code
       FROM student_warnings w
       JOIN laboratories l ON l.id = w.lab_id
       JOIN users u ON u.id = w.student_id_fk
       WHERE w.id = ?`
    )
    .get(warningId);

  if (!warning) return res.status(404).json({ error: 'Warning record not found.' });
  if (!getInstructorMembership(req.user.id, warning.lab_id)) {
    return res.status(403).json({
      error: `You can only clear or adjust warnings issued by your own assigned laboratories (this warning belongs to ${warning.lab_name}).`,
    });
  }
  if (warning.status !== 'Active') {
    return res.status(400).json({ error: `Warning is already marked ${warning.status}.` });
  }

  db.prepare(
    `UPDATE student_warnings
     SET status = ?, cleared_by = ?, clear_reason = ?, cleared_at = datetime('now')
     WHERE id = ?`
  ).run(status, req.user.id, clear_reason.trim(), warningId);

  const elig = recalculateStudentEligibility(warning.student_id_fk);

  createNotification({
    userId: warning.student_id_fk,
    title: `Warning ${status}`,
    message: `Your warning from ${warning.lab_name} was marked ${status} by ${req.user.full_name}. Reason: ${clear_reason.trim()}. School-wide status is now ${elig.status} (${elig.activeCount} active warning(s)).`,
    category: 'warning',
    link: '/student/warnings',
  });

  logAudit({
    labId: warning.lab_id,
    user: req.user,
    action: 'RESOLVE_WARNING',
    entityType: 'student_warning',
    entityId: warningId,
    details: `Marked warning #${warningId} for ${warning.student_name} (${warning.student_code}) as ${status}. Reason: ${clear_reason.trim()}. New school-wide eligibility: ${elig.status}.`,
  });

  return res.json({
    message: `Warning ${status.toLowerCase()}. Student's school-wide eligibility is now ${elig.status}.`,
    eligibility: elig,
  });
});

module.exports = router;
