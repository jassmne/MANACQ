const { db, runTransaction } = require('../db');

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

function computeClampedPickupOpensIso(windowStartIso, pickupBeforeMinutes, operatingOpen) {
  const startD = new Date(windowStartIso);
  const [openH, openM] = String(operatingOpen || '07:00').split(':').map(Number);
  const labOpenD = new Date(startD);
  labOpenD.setHours(isNaN(openH) ? 7 : openH, isNaN(openM) ? 0 : openM, 0, 0);

  const rawOpensMs = startD.getTime() - Math.max(0, Number(pickupBeforeMinutes || 0)) * 60 * 1000;
  return new Date(Math.max(rawOpensMs, labOpenD.getTime())).toISOString();
}

function normalizeDepartmentCollege(department) {
  const dept = String(department || '').trim();
  if (!dept) return '';
  if (dept === 'Department of Chemistry & Physics') return 'College of Arts and Sciences (CAS)';
  if (dept === 'Department of Electronics & Electrical Engineering') return 'College of Engineering (COE)';
  return dept;
}

function getStudentCollegeFromProgram(programSection) {
  const text = String(programSection || '').trim().toUpperCase();
  if (/^BSIS\b/.test(text)) return 'College of Computer Studies (CCS)';
  if (/^(BSHM|BACHELOR OF SCIENCE IN HOSPITALITY)/.test(text)) {
    return 'College of Business Management and Accountancy (CBMA)';
  }
  if (/^BSCE\b/.test(text)) return 'College of Engineering (COE)';
  if (/^(BIT-ADT|BIT-AT|BIT\b|BSINDTECH\b)/.test(text)) {
    return 'College of Industrial Technology (CIT)';
  }
  if (/^(BECED|BPED|BSED|BSNED|BEED|BTLED)\b/.test(text)) {
    return 'College of Education (COED)';
  }
  if (/^(BS PSYCHOLOGY|BA SOCIAL SCIENCE)\b/.test(text)) {
    return 'College of Arts and Sciences (CAS)';
  }
  return 'College of Arts and Sciences (CAS)';
}

function studentCanAccessLab(student, lab) {
  if (!student || student.role !== 'student') return true;
  const studentCollege = normalizeDepartmentCollege(student.department || getStudentCollegeFromProgram(student.program_section));
  const labCollege = normalizeDepartmentCollege(lab.department || lab.lab_department);
  if (!labCollege) return true;
  if (studentCollege === labCollege) return true;

  const prog = String(student.program_section || '').toUpperCase();
  if (prog.startsWith('BSED-SCIENCE') && labCollege === 'College of Arts and Sciences (CAS)') {
    return true;
  }
  return false;
}

function instructorCanAccessLab(instructor, lab) {
  if (!instructor || instructor.role !== 'instructor') return true;
  const instCollege = normalizeDepartmentCollege(instructor.department);
  const labCollege = normalizeDepartmentCollege(lab?.department || lab?.lab_department);
  if (!instCollege || !labCollege) return true;
  return instCollege === labCollege;
}

function getEffectiveMaxQty(item, labDefaultMaxQty = 5) {
  if (item.max_qty_override !== null && item.max_qty_override !== undefined && Number(item.max_qty_override) > 0) {
    return Number(item.max_qty_override);
  }
  return Number(item.max_qty_per_request || labDefaultMaxQty || 5);
}

async function getTimeWindowAvailability(itemId, windowStartIso, windowEndIso, excludeRequestId = null) {
  const item = await db.get('SELECT * FROM inventory_items WHERE id = ?', Number(itemId));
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

  const row = await db.get(
    `SELECT COALESCE(SUM(quantity - COALESCE(returned_qty, 0)), 0) AS overlapping_qty
     FROM borrow_requests
     WHERE item_id = ?
       AND request_type = 'equipment'
       AND status IN ('Approved', 'Released', 'Overdue')
       AND window_start IS NOT NULL
       AND window_end IS NOT NULL
       AND window_start < ?
       AND COALESCE(return_deadline_at, window_end) > ?${excludeSql}`,
    ...params
  );

  const reservedInWindow = Number(row?.overlapping_qty || 0);
  const availableForWindow = Math.max(0, capacity - reservedInWindow);

  return {
    capacity,
    reserved_in_window: reservedInWindow,
    available_for_window: availableForWindow,
  };
}

async function syncEquipmentLiveAvailability(itemId) {
  const item = await db.get('SELECT * FROM inventory_items WHERE id = ?', Number(itemId));
  if (!item || item.item_type !== 'equipment') return;

  const capacity = Math.max(0, Number(item.total_qty || 0) - Number(item.unavailable_qty || 0));
  const outRow = await db.get(
    `SELECT COALESCE(SUM(quantity - COALESCE(returned_qty, 0)), 0) AS currently_out
     FROM borrow_requests
     WHERE item_id = ?
       AND request_type = 'equipment'
       AND status IN ('Released', 'Overdue')`,
    Number(itemId)
  );

  const liveAvail = Math.max(0, capacity - Number(outRow?.currently_out || 0));
  await db.run(`UPDATE inventory_items SET available_qty = ?, updated_at = datetime('now') WHERE id = ?`, liveAvail, Number(itemId));
}

async function logAudit({ labId = null, user, action, entityType, entityId = '', details = '' }) {
  await db.run(
    `INSERT INTO audit_logs (lab_id, user_id, user_name, user_role, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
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

async function createNotification({ userId, title, message, category = 'system', link = '' }) {
  await db.run(
    `INSERT INTO notifications (user_id, title, message, category, link)
     VALUES (?, ?, ?, ?, ?)`,
    userId,
    title,
    message,
    category,
    link
  );
}

async function notifyLabInstructors(labId, { title, message, category = 'lab', link = '', excludeUserId = null }) {
  const lab = await db.get('SELECT id, department FROM laboratories WHERE id = ?', Number(labId));
  if (!lab) return;
  const allInst = await db.all(`SELECT id, role, department FROM users WHERE role = 'instructor' AND is_verified = 1`);
  const instructors = allInst.filter((u) => instructorCanAccessLab(u, lab));

  for (const inst of instructors) {
    if (excludeUserId && inst.id === excludeUserId) continue;
    await createNotification({ userId: inst.id, title, message, category, link });
  }
}

async function getInstructorLabIds(instructorId) {
  const instructor = await db.get('SELECT id, role, department FROM users WHERE id = ?', instructorId);
  if (!instructor || instructor.role !== 'instructor') return [];
  const labs = await db.all(`SELECT id, department FROM laboratories ORDER BY name ASC`);
  return labs.filter((lab) => instructorCanAccessLab(instructor, lab)).map((lab) => lab.id);
}

async function getInstructorMembership(instructorId, labId) {
  const instructor = await db.get('SELECT id, role, department FROM users WHERE id = ?', instructorId);
  if (!instructor || instructor.role !== 'instructor') return undefined;
  const lab = await db.get(`SELECT id, department FROM laboratories WHERE id = ?`, Number(labId));
  if (!lab || !instructorCanAccessLab(instructor, lab)) return undefined;
  return {
    instructor_id: instructor.id,
    lab_id: lab.id,
    lab_department: lab.department,
    role: 'instructor',
    status: 'active',
  };
}

function generateCode(prefix) {
  const yr = new Date().getFullYear();
  const rand = Math.floor(10000 + Math.random() * 90000);
  return `${prefix}-${yr}-${rand}`;
}

async function sweepAutomaticStatuses() {
  const nowIso = new Date().toISOString();

  await runTransaction(async () => {
    const expiredReqs = await db.all(
      `SELECT r.*, i.name AS item_name, i.available_qty, l.name AS lab_name
       FROM borrow_requests r
       JOIN inventory_items i ON i.id = r.item_id
       JOIN laboratories l ON l.id = r.lab_id
       WHERE r.status = 'Approved'
         AND r.request_type = 'equipment'
         AND r.pickup_expires_at IS NOT NULL
         AND r.pickup_expires_at < ?`,
      nowIso
    );

    for (const req of expiredReqs) {
      const updated = await db.run(
        `UPDATE borrow_requests
         SET status = 'Expired', updated_at = datetime('now'), version = version + 1
         WHERE id = ? AND status = 'Approved'`,
        req.id
      );

      if (updated.changes > 0) {
        await syncEquipmentLiveAvailability(req.item_id);

        await db.run(
          `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, reference_id)
           VALUES (?, ?, 'Unreserved', ?, ?, ?, 'Reservation auto-expired after pickup grace period', ?)`,
          req.item_id,
          req.lab_id,
          Number(req.quantity),
          Number(req.available_qty),
          Number(req.available_qty),
          req.request_code
        );

        await logAudit({
          labId: req.lab_id,
          user: null,
          action: 'AUTO_EXPIRE_REQUEST',
          entityType: 'borrow_request',
          entityId: req.request_code,
          details: `Reservation expired for ${req.item_name} (qty ${req.quantity}, ${req.session_label || 'scheduled slot'}); slot released.`,
        });

        await createNotification({
          userId: req.student_id_fk,
          title: 'Reservation Expired',
          message: `Your approved reservation ${req.request_code} for ${req.item_name} (${req.lab_name}) expired after the pickup grace period.`,
          category: 'pickup',
          link: '/student/requests',
        });
      }
    }

    const overdueReqs = await db.all(
      `SELECT r.*, i.name AS item_name, l.name AS lab_name, u.full_name AS student_name, u.student_id AS student_code
       FROM borrow_requests r
       JOIN inventory_items i ON i.id = r.item_id
       JOIN laboratories l ON l.id = r.lab_id
       JOIN users u ON u.id = r.student_id_fk
       WHERE r.status = 'Released'
         AND r.request_type = 'equipment'
         AND r.return_deadline_at IS NOT NULL
         AND r.return_deadline_at < ?`,
      nowIso
    );

    for (const req of overdueReqs) {
      const updated = await db.run(
        `UPDATE borrow_requests
         SET status = 'Overdue', updated_at = datetime('now'), version = version + 1
         WHERE id = ? AND status = 'Released'`,
        req.id
      );

      if (updated.changes > 0) {
        await logAudit({
          labId: req.lab_id,
          user: null,
          action: 'AUTO_MARK_OVERDUE',
          entityType: 'borrow_request',
          entityId: req.request_code,
          details: `Student ${req.student_name} (${req.student_code}) marked Overdue for ${req.item_name} (past session end + return buffer).`,
        });

        await createNotification({
          userId: req.student_id_fk,
          title: 'Equipment Return Overdue',
          message: `${req.item_name} (${req.request_code}) from ${req.lab_name} is now OVERDUE (past session end + buffer). Please return it immediately.`,
          category: 'overdue',
          link: '/student/history',
        });

        await notifyLabInstructors(req.lab_id, {
          title: 'Equipment Overdue Alert',
          message: `${req.student_name} (${req.student_code}) has not returned ${req.item_name} (${req.request_code}) past the return deadline.`,
          category: 'overdue',
          link: '/instructor/returns',
        });
      }
    }
  });
}

module.exports = {
  computeStockStatus,
  timeToMinutes,
  minutesToHHMM,
  isWithinOperatingHours,
  computeClampedPickupOpensIso,
  normalizeDepartmentCollege,
  getStudentCollegeFromProgram,
  studentCanAccessLab,
  instructorCanAccessLab,
  getEffectiveMaxQty,
  getTimeWindowAvailability,
  syncEquipmentLiveAvailability,
  logAudit,
  createNotification,
  notifyLabInstructors,
  getInstructorLabIds,
  getInstructorMembership,
  generateCode,
  sweepAutomaticStatuses,
};
