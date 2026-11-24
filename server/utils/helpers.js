const { db, runTransaction } = require('../db');

function getSchoolWidePolicy() {
  const rows = db.prepare(`SELECT key, value FROM system_settings WHERE key LIKE 'warning_%'`).all();
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const restrictionThreshold = Number(map.warning_restriction_threshold || 3);
  const banThreshold = Number(map.warning_ban_threshold || 5);
  const restrictionDays = Number(map.warning_restriction_days || 7);

  return {
    scope: 'School-Wide',
    restriction_threshold: restrictionThreshold,
    ban_threshold: banThreshold,
    restriction_days: restrictionDays,
    description: `Warnings are tracked school-wide across all CHMSU laboratories. Reaching ${restrictionThreshold} active warnings places a student under Temporary Restriction (${restrictionDays} days) across every laboratory; reaching ${banThreshold} active warnings results in a School-Wide Ban until warnings are formally cleared by the issuing Lab In-charge.`,
  };
}

const SCHOOL_WIDE_POLICY = getSchoolWidePolicy();

function computeStockStatus(item) {
  const avail = Number(item.available_qty ?? 0);
  const reorder = Number(item.reorder_level ?? 0);
  if (avail <= 0) return 'Out of Stock';
  if (avail <= reorder) return 'Low Stock';
  return 'In Stock';
}

function timeToMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (isNaN(h) ? 0 : h) * 60 + (isNaN(m) ? 0 : m);
}

function minutesToHHMM(totalMins) {
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Validates that a borrowing/session time window fits inside the laboratory's operating hours
 * INCLUDING the post-session return buffer (end_time + return_buffer_minutes <= operating_close).
 */
function isWithinOperatingHours(startIso, endIso, operatingOpen, operatingClose, returnBufferMinutes = 0) {
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) {
    return { valid: false, error: 'End time must be later than start time.' };
  }
  if (start.toDateString() !== end.toDateString()) {
    return { valid: false, error: 'Start and end time must fall within the same laboratory operating day.' };
  }

  const startMins = start.getHours() * 60 + start.getMinutes();
  const endMins = end.getHours() * 60 + end.getMinutes();
  const openMins = timeToMinutes(operatingOpen || '07:00');
  const closeMins = timeToMinutes(operatingClose || '21:00');
  const buffer = Math.max(0, Number(returnBufferMinutes || 0));

  if (startMins < openMins) {
    return {
      valid: false,
      error: `Start time cannot be earlier than the laboratory opening time (${operatingOpen}).`,
    };
  }
  if (endMins + buffer > closeMins) {
    const latestEnd = minutesToHHMM(Math.max(openMins, closeMins - buffer));
    return {
      valid: false,
      error: `End time plus the ${buffer}-minute return buffer (${minutesToHHMM(
        endMins + buffer
      )}) exceeds the laboratory closing time (${operatingClose}). Latest allowed end time is ${latestEnd}.`,
    };
  }
  return { valid: true };
}

/**
 * Computes pickup_opens_at = MAX(window_start - pickup_window_before_minutes, lab opening time on that day).
 * Ensures the pickup window NEVER opens before the laboratory's opening time.
 */
function computeClampedPickupOpensIso(windowStartIso, pickupBeforeMinutes, operatingOpen) {
  const startD = new Date(windowStartIso);
  const [openH, openM] = String(operatingOpen || '07:00').split(':').map(Number);
  const labOpenD = new Date(startD);
  labOpenD.setHours(isNaN(openH) ? 7 : openH, isNaN(openM) ? 0 : openM, 0, 0);

  const rawOpensMs = startD.getTime() - Math.max(0, Number(pickupBeforeMinutes || 0)) * 60 * 1000;
  return new Date(Math.max(rawOpensMs, labOpenD.getTime())).toISOString();
}

function getEffectiveMaxQty(item, labDefaultMaxQty = 5) {
  if (item.max_qty_override !== null && item.max_qty_override !== undefined && Number(item.max_qty_override) > 0) {
    return Number(item.max_qty_override);
  }
  return Number(item.max_qty_per_request || labDefaultMaxQty || 5);
}

/**
 * REAL DATABASE TIME-OVERLAP AVAILABILITY RULE
 */
function getTimeWindowAvailability(itemId, windowStartIso, windowEndIso, excludeRequestId = null) {
  const item = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(Number(itemId));
  if (!item || !item.is_active || item.condition === 'Unavailable') {
    return { capacity: 0, reserved_in_window: 0, available_for_window: 0 };
  }

  if (item.item_type === 'consumable') {
    const qty = Math.max(0, Number(item.available_qty || 0));
    return { capacity: qty, reserved_in_window: 0, available_for_window: qty };
  }

  const capacity = Math.max(0, Number(item.total_qty || 0) - Number(item.unavailable_qty || 0));
  if (!windowStartIso || !windowEndIso) {
    return {
      capacity,
      reserved_in_window: Math.max(0, capacity - Number(item.available_qty || 0)),
      available_for_window: Math.max(0, Number(item.available_qty || 0)),
    };
  }

  const params = [Number(itemId), windowEndIso, windowStartIso];
  let excludeSql = '';
  if (excludeRequestId) {
    excludeSql = ' AND id != ?';
    params.push(Number(excludeRequestId));
  }

  const row = db
    .prepare(
      `SELECT COALESCE(SUM(quantity - COALESCE(returned_qty, 0)), 0) AS overlapping_qty
       FROM borrow_requests
       WHERE item_id = ?
         AND request_type = 'equipment'
         AND status IN ('Approved', 'Released', 'Overdue')
         AND window_start IS NOT NULL
         AND window_end IS NOT NULL
         AND window_start < ?
         AND COALESCE(return_deadline_at, window_end) > ?${excludeSql}`
    )
    .get(...params);

  const reservedInWindow = Number(row?.overlapping_qty || 0);
  const availableForWindow = Math.max(0, capacity - reservedInWindow);

  return {
    capacity,
    reserved_in_window: reservedInWindow,
    available_for_window: availableForWindow,
  };
}

function syncEquipmentLiveAvailability(itemId) {
  const item = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(Number(itemId));
  if (!item || item.item_type !== 'equipment') return;

  const capacity = Math.max(0, Number(item.total_qty || 0) - Number(item.unavailable_qty || 0));
  const outRow = db
    .prepare(
      `SELECT COALESCE(SUM(quantity - COALESCE(returned_qty, 0)), 0) AS currently_out
       FROM borrow_requests
       WHERE item_id = ?
         AND request_type = 'equipment'
         AND status IN ('Released', 'Overdue')`
    )
    .get(Number(itemId));

  const liveAvail = Math.max(0, capacity - Number(outRow?.currently_out || 0));
  db.prepare(`UPDATE inventory_items SET available_qty = ?, updated_at = datetime('now') WHERE id = ?`).run(
    liveAvail,
    Number(itemId)
  );
}

function logAudit({ labId = null, user, action, entityType, entityId = '', details = '' }) {
  db.prepare(
    `INSERT INTO audit_logs (lab_id, user_id, user_name, user_role, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    labId,
    user ? user.id : null,
    user ? user.full_name : 'System',
    user ? user.role : 'system',
    action,
    entityType,
    String(entityId || ''),
    details
  );
}

function createNotification({ userId, title, message, category = 'system', link = '' }) {
  db.prepare(
    `INSERT INTO notifications (user_id, title, message, category, link)
     VALUES (?, ?, ?, ?, ?)`
  ).run(userId, title, message, category, link);
}

function notifyLabInstructors(labId, { title, message, category = 'lab', link = '', excludeUserId = null }) {
  const members = db
    .prepare(`SELECT instructor_id FROM lab_memberships WHERE lab_id = ? AND status = 'active'`)
    .all(labId);

  for (const m of members) {
    if (excludeUserId && m.instructor_id === excludeUserId) continue;
    createNotification({ userId: m.instructor_id, title, message, category, link });
  }
}

function getInstructorLabIds(instructorId) {
  return db
    .prepare(`SELECT lab_id FROM lab_memberships WHERE instructor_id = ? AND status = 'active'`)
    .all(instructorId)
    .map((r) => r.lab_id);
}

function getInstructorMembership(instructorId, labId) {
  return db
    .prepare(`SELECT * FROM lab_memberships WHERE instructor_id = ? AND lab_id = ? AND status = 'active'`)
    .get(instructorId, labId);
}

function recalculateStudentEligibility(studentId) {
  const policy = getSchoolWidePolicy();
  const row = db
    .prepare(`SELECT COUNT(*) AS active_count FROM student_warnings WHERE student_id_fk = ? AND status = 'Active'`)
    .get(studentId);

  const activeCount = Number(row?.active_count || 0);
  let status = 'Eligible';
  let restrictedUntil = null;

  if (activeCount >= policy.ban_threshold) {
    status = 'Banned';
  } else if (activeCount >= policy.restriction_threshold) {
    status = 'Temporarily Restricted';
    const existing = db.prepare('SELECT restricted_until FROM users WHERE id = ?').get(studentId);
    if (existing?.restricted_until && new Date(existing.restricted_until) > new Date()) {
      restrictedUntil = existing.restricted_until;
    } else {
      const until = new Date(Date.now() + policy.restriction_days * 24 * 60 * 60 * 1000);
      restrictedUntil = until.toISOString();
    }
  }

  db.prepare(
    `UPDATE users
     SET warning_count = ?, eligibility_status = ?, restricted_until = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(activeCount, status, restrictedUntil, studentId);

  return { activeCount, status, restrictedUntil };
}

function recalculateAllStudentsEligibility() {
  const students = db.prepare(`SELECT id FROM users WHERE role = 'student'`).all();
  for (const s of students) {
    recalculateStudentEligibility(s.id);
  }
}

function generateCode(prefix) {
  const yr = new Date().getFullYear();
  const rand = Math.floor(10000 + Math.random() * 90000);
  return `${prefix}-${yr}-${rand}`;
}

function sweepAutomaticStatuses() {
  const nowIso = new Date().toISOString();

  runTransaction(() => {
    const expiredReqs = db
      .prepare(
        `SELECT r.*, i.name AS item_name, i.available_qty, l.name AS lab_name
         FROM borrow_requests r
         JOIN inventory_items i ON i.id = r.item_id
         JOIN laboratories l ON l.id = r.lab_id
         WHERE r.status = 'Approved'
           AND r.request_type = 'equipment'
           AND r.pickup_expires_at IS NOT NULL
           AND r.pickup_expires_at < ?`
      )
      .all(nowIso);

    for (const req of expiredReqs) {
      const updated = db
        .prepare(
          `UPDATE borrow_requests
           SET status = 'Expired', updated_at = datetime('now'), version = version + 1
           WHERE id = ? AND status = 'Approved'`
        )
        .run(req.id);

      if (updated.changes > 0) {
        syncEquipmentLiveAvailability(req.item_id);

        db.prepare(
          `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, reference_id)
           VALUES (?, ?, 'Unreserved', ?, ?, ?, 'Reservation auto-expired after pickup grace period', ?)`
        ).run(
          req.item_id,
          req.lab_id,
          Number(req.quantity),
          Number(req.available_qty),
          Number(req.available_qty),
          req.request_code
        );

        logAudit({
          labId: req.lab_id,
          user: null,
          action: 'AUTO_EXPIRE_REQUEST',
          entityType: 'borrow_request',
          entityId: req.request_code,
          details: `Reservation expired for ${req.item_name} (qty ${req.quantity}, ${req.session_label || 'scheduled slot'}); slot released.`,
        });

        createNotification({
          userId: req.student_id_fk,
          title: 'Reservation Expired',
          message: `Your approved reservation ${req.request_code} for ${req.item_name} (${req.lab_name}) expired after the pickup grace period.`,
          category: 'pickup',
          link: '/student/requests',
        });
      }
    }

    const overdueReqs = db
      .prepare(
        `SELECT r.*, i.name AS item_name, l.name AS lab_name, u.full_name AS student_name, u.student_id AS student_code
         FROM borrow_requests r
         JOIN inventory_items i ON i.id = r.item_id
         JOIN laboratories l ON l.id = r.lab_id
         JOIN users u ON u.id = r.student_id_fk
         WHERE r.status = 'Released'
           AND r.request_type = 'equipment'
           AND r.return_deadline_at IS NOT NULL
           AND r.return_deadline_at < ?`
      )
      .all(nowIso);

    for (const req of overdueReqs) {
      const updated = db
        .prepare(
          `UPDATE borrow_requests
           SET status = 'Overdue', updated_at = datetime('now'), version = version + 1
           WHERE id = ? AND status = 'Released'`
        )
        .run(req.id);

      if (updated.changes > 0) {
        const existingWarn = db
          .prepare(`SELECT id FROM student_warnings WHERE request_id = ? AND warning_type = 'Overdue'`)
          .get(req.id);

        if (!existingWarn) {
          db.prepare(
            `INSERT INTO student_warnings (student_id_fk, lab_id, request_id, warning_type, reason, status)
             VALUES (?, ?, ?, 'Overdue', ?, 'Active')`
          ).run(
            req.student_id_fk,
            req.lab_id,
            req.id,
            `Failed to return ${req.item_name} (${req.request_code}) past session end time & return buffer (${new Date(
              req.return_deadline_at
            ).toLocaleString()}).`
          );

          const elig = recalculateStudentEligibility(req.student_id_fk);

          logAudit({
            labId: req.lab_id,
            user: null,
            action: 'AUTO_OVERDUE_WARNING',
            entityType: 'student_warning',
            entityId: req.request_code,
            details: `Student ${req.student_name} (${req.student_code}) marked Overdue for ${req.item_name}. School-wide warnings: ${elig.activeCount} (${elig.status}).`,
          });

          createNotification({
            userId: req.student_id_fk,
            title: 'Overdue Item & School-Wide Warning Issued',
            message: `${req.item_name} (${req.request_code}) from ${req.lab_name} is now OVERDUE (past session end + buffer). Active school-wide warnings: ${elig.activeCount} (${elig.status}).`,
            category: 'overdue',
            link: '/student/warnings',
          });

          notifyLabInstructors(req.lab_id, {
            title: 'Equipment Overdue Alert',
            message: `${req.student_name} (${req.student_code}) has not returned ${req.item_name} (${req.request_code}). Marked Overdue with automatic school-wide warning.`,
            category: 'overdue',
            link: '/instructor/returns',
          });
        }
      }
    }
  });
}

module.exports = {
  SCHOOL_WIDE_POLICY,
  getSchoolWidePolicy,
  computeStockStatus,
  timeToMinutes,
  minutesToHHMM,
  isWithinOperatingHours,
  computeClampedPickupOpensIso,
  getEffectiveMaxQty,
  getTimeWindowAvailability,
  syncEquipmentLiveAvailability,
  logAudit,
  createNotification,
  notifyLabInstructors,
  getInstructorLabIds,
  getInstructorMembership,
  recalculateStudentEligibility,
  recalculateAllStudentsEligibility,
  generateCode,
  sweepAutomaticStatuses,
};
