const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const XLSX = require('xlsx');
const { db, uploadsDir, runTransaction } = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const {
  computeStockStatus,
  getEffectiveMaxQty,
  getTimeWindowAvailability,
  studentCanAccessLab,
  instructorCanAccessLab,
  getInstructorLabIds,
  getInstructorMembership,
  logAudit,
  sweepAutomaticStatuses,
} = require('../utils/helpers');

const router = express.Router();

const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, uploadsDir),
  filename: (_, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}_${safe}`);
  },
});

const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } });
const memoryUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

function formatItem(row, windowStart = null, windowEnd = null) {
  let windowAvail = null;
  if (windowStart && windowEnd && row.item_type === 'equipment') {
    windowAvail = getTimeWindowAvailability(row.id, windowStart, windowEnd);
  }
  const effectiveAvail = windowAvail ? windowAvail.available_for_window : Number(row.available_qty ?? 0);
  const stockStatus = computeStockStatus({ ...row, available_qty: effectiveAvail });

  let expiryStatus = null;
  if (row.item_type === 'consumable' && row.expiry_date) {
    const days = Math.ceil((new Date(row.expiry_date).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    if (days < 0) expiryStatus = 'Expired';
    else if (days <= 30) expiryStatus = 'Expiring Soon';
    else expiryStatus = 'Valid';
  }
  return {
    ...row,
    is_active: Boolean(row.is_active),
    stock_status: stockStatus,
    expiry_status: expiryStatus,
    effective_max_qty: getEffectiveMaxQty(row),
    window_capacity: windowAvail ? windowAvail.capacity : Math.max(0, Number(row.total_qty) - Number(row.unavailable_qty || 0)),
    window_reserved_qty: windowAvail ? windowAvail.reserved_in_window : 0,
    window_available_qty: effectiveAvail,
  };
}

router.get('/', authenticate, (req, res) => {
  sweepAutomaticStatuses();

  const { lab_id, category, item_type, search, include_inactive, window_start, window_end } = req.query;
  const conditions = [];
  const params = [];

  if (req.user.role === 'student') {
    conditions.push('i.is_active = 1');
    conditions.push("i.condition != 'Unavailable'");
    // For equipment: show if operational capacity > 0 (since availability depends on time slot!)
    // For consumables: show if available_qty > 0
    conditions.push(
      "((i.item_type = 'equipment' AND (i.total_qty - i.unavailable_qty) > 0) OR (i.item_type = 'consumable' AND i.available_qty > 0))"
    );
  } else {
    const labIds = getInstructorLabIds(req.user.id);
    if (labIds.length === 0) return res.json({ items: [], categories: [] });
    conditions.push(`i.lab_id IN (${labIds.map(() => '?').join(',')})`);
    params.push(...labIds);
    if (include_inactive !== 'true') {
      conditions.push('i.is_active = 1');
    }
  }

  if (lab_id && Number(lab_id) > 0) {
    conditions.push('i.lab_id = ?');
    params.push(Number(lab_id));
  }
  if (category && category !== 'all') {
    conditions.push('i.category = ?');
    params.push(category);
  }
  if (item_type && ['equipment', 'consumable'].includes(item_type)) {
    conditions.push('i.item_type = ?');
    params.push(item_type);
  }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    conditions.push('(i.name LIKE ? OR i.serial_number LIKE ? OR i.category LIKE ? OR i.description LIKE ? OR l.name LIKE ?)');
    params.push(q, q, q, q, q);
  }

  const sql = `
    SELECT i.*,
           l.name AS lab_name, l.code AS lab_code, l.department AS lab_department, l.building AS lab_building, l.room AS lab_room,
           l.operating_open, l.operating_close, l.return_buffer_minutes,
           l.pickup_window_before_minutes, l.pickup_grace_minutes, l.max_qty_per_request,
           (SELECT COUNT(*) FROM item_attachments a WHERE a.item_id = i.id) AS attachment_count
    FROM inventory_items i
    JOIN laboratories l ON l.id = i.lab_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY i.item_type ASC, i.name ASC
  `;

  const wStart = window_start ? String(window_start) : null;
  const wEnd = window_end ? String(window_end) : null;

  const rawRows = db.prepare(sql).all(...params);
  const scopedRows =
    req.user.role === 'student' ? rawRows.filter((row) => studentCanAccessLab(req.user, row)) : rawRows;

  const allInstructors = db
    .prepare(`SELECT id, full_name, role, department FROM users WHERE role = 'instructor' AND is_verified = 1 ORDER BY full_name ASC`)
    .all();

  const rows = scopedRows.map((row) => {
    const inCharges = allInstructors
      .filter((u) => instructorCanAccessLab(u, row))
      .map((u) => ({ full_name: u.full_name, role: 'instructor' }));
    return {
      ...formatItem(row, wStart, wEnd),
      in_charges: inCharges,
    };
  });

  const categories = [...new Set(rows.map((r) => r.category).filter(Boolean))].sort();
  return res.json({ items: rows, categories });
});

router.get('/:id', authenticate, (req, res) => {
  const itemId = Number(req.params.id);
  const { window_start, window_end } = req.query;

  const item = db
    .prepare(
      `SELECT i.*,
              l.name AS lab_name, l.code AS lab_code, l.department AS lab_department, l.building AS lab_building, l.room AS lab_room,
              l.operating_open, l.operating_close, l.return_buffer_minutes,
              l.pickup_window_before_minutes, l.pickup_grace_minutes, l.max_qty_per_request
       FROM inventory_items i
       JOIN laboratories l ON l.id = i.lab_id
       WHERE i.id = ?`
    )
    .get(itemId);

  if (!item) return res.status(404).json({ error: 'Item not found.' });

  if (req.user.role === 'instructor') {
    if (!getInstructorMembership(req.user.id, item.lab_id)) {
      return res.status(403).json({ error: 'You are not assigned to this item\'s laboratory.' });
    }
  } else if (!item.is_active) {
    return res.status(404).json({ error: 'Item is not available.' });
  } else if (!studentCanAccessLab(req.user, item)) {
    return res.status(403).json({ error: 'This item belongs to another college laboratory.' });
  }

  const attachments = db
    .prepare(
      `SELECT a.*, u.full_name AS uploaded_by_name
       FROM item_attachments a
       LEFT JOIN users u ON u.id = a.uploaded_by
       WHERE a.item_id = ?
       ORDER BY a.created_at DESC`
    )
    .all(itemId);

  const inCharges = db
    .prepare(`SELECT full_name, email, role, department FROM users WHERE role = 'instructor' AND is_verified = 1 ORDER BY full_name ASC`)
    .all()
    .filter((u) => instructorCanAccessLab(u, item))
    .map((u) => ({ full_name: u.full_name, email: u.email, role: 'instructor' }));

  let movements = [];
  let repairs = [];
  if (req.user.role === 'instructor') {
    movements = db
      .prepare(
        `SELECT sm.*, u.full_name AS performed_by_name
         FROM stock_movements sm
         LEFT JOIN users u ON u.id = sm.performed_by
         WHERE sm.item_id = ?
         ORDER BY sm.created_at DESC LIMIT 50`
      )
      .all(itemId);

    repairs = db
      .prepare(
        `SELECT rr.*, u.full_name AS recorded_by_name
         FROM repair_records rr
         LEFT JOIN users u ON u.id = rr.recorded_by
         WHERE rr.item_id = ?
         ORDER BY rr.created_at DESC`
      )
      .all(itemId);
  }

  return res.json({
    item: {
      ...formatItem(item, window_start ? String(window_start) : null, window_end ? String(window_end) : null),
      in_charges: inCharges,
    },
    attachments,
    movements,
    repairs,
  });
});

router.post('/', authenticate, requireRole('instructor'), (req, res) => {
  try {
    const {
      lab_id,
      item_type,
      name,
      category,
      description = '',
      total_qty,
      unit = 'pcs',
      reorder_level = 5,
      max_qty_override = null,
      condition = 'Good',
      storage_location = '',
      serial_number = '',
      expiry_date = null,
      lot_number = '',
      safety_note = '',
    } = req.body;

    const labId = Number(lab_id);
    if (!getInstructorMembership(req.user.id, labId)) {
      return res.status(403).json({ error: 'You are not assigned to this laboratory.' });
    }
    if (!['equipment', 'consumable'].includes(item_type) || !name || !category) {
      return res.status(400).json({ error: 'Item type, name, and category are required.' });
    }
    const qty = Number(total_qty);
    if (isNaN(qty) || qty < 0) {
      return res.status(400).json({ error: 'Valid non-negative quantity is required.' });
    }

    const cleanMaxOverride =
      max_qty_override !== null && max_qty_override !== '' && Number(max_qty_override) > 0
        ? Number(max_qty_override)
        : null;

    const itemId = runTransaction(() => {
      const info = db
        .prepare(
          `INSERT INTO inventory_items (
            lab_id, item_type, name, category, description, total_qty, available_qty,
            unit, reorder_level, max_qty_override, condition, storage_location, serial_number,
            expiry_date, lot_number, safety_note, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          labId,
          item_type,
          name.trim(),
          category.trim(),
          String(description).trim(),
          qty,
          condition === 'Unavailable' ? 0 : qty,
          String(unit || 'pcs').trim(),
          Number(reorder_level) || 0,
          cleanMaxOverride,
          condition,
          String(storage_location).trim(),
          String(serial_number).trim(),
          item_type === 'consumable' && expiry_date ? expiry_date : null,
          String(lot_number).trim(),
          String(safety_note).trim(),
          req.user.id
        );

      const newId = Number(info.lastInsertRowid);
      db.prepare(
        `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, performed_by)
         VALUES (?, ?, 'Initial', ?, 0, ?, 'Initial inventory registration', ?)`
      ).run(newId, labId, qty, qty, req.user.id);

      logAudit({
        labId,
        user: req.user,
        action: 'CREATE_INVENTORY_ITEM',
        entityType: 'inventory_item',
        entityId: newId,
        details: `Added ${item_type} "${name.trim()}" (qty: ${qty} ${unit}).`,
      });

      return newId;
    });

    const created = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(itemId);
    return res.status(201).json({ message: 'Item added to inventory.', item: formatItem(created) });
  } catch (err) {
    console.error('Create item error:', err);
    return res.status(500).json({ error: 'Failed to create inventory item.' });
  }
});

router.put('/:id', authenticate, requireRole('instructor'), (req, res) => {
  const itemId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(itemId);
  if (!existing) return res.status(404).json({ error: 'Item not found.' });
  if (!getInstructorMembership(req.user.id, existing.lab_id)) {
    return res.status(403).json({ error: 'Not authorized for this laboratory.' });
  }

  const {
    name,
    category,
    description,
    unit,
    reorder_level,
    max_qty_override,
    condition,
    storage_location,
    serial_number,
    expiry_date,
    lot_number,
    safety_note,
  } = req.body;

  const cleanMaxOverride =
    max_qty_override === undefined
      ? existing.max_qty_override
      : max_qty_override === null || max_qty_override === '' || Number(max_qty_override) <= 0
        ? null
        : Number(max_qty_override);

  db.prepare(
    `UPDATE inventory_items
     SET name = ?, category = ?, description = ?, unit = ?, reorder_level = ?, max_qty_override = ?,
         condition = ?, storage_location = ?, serial_number = ?,
         expiry_date = ?, lot_number = ?, safety_note = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    String(name || existing.name).trim(),
    String(category || existing.category).trim(),
    String(description ?? existing.description).trim(),
    String(unit || existing.unit).trim(),
    reorder_level !== undefined ? Number(reorder_level) : existing.reorder_level,
    cleanMaxOverride,
    condition || existing.condition,
    String(storage_location ?? existing.storage_location).trim(),
    String(serial_number ?? existing.serial_number).trim(),
    existing.item_type === 'consumable' ? expiry_date || null : null,
    String(lot_number ?? existing.lot_number).trim(),
    String(safety_note ?? existing.safety_note).trim(),
    itemId
  );

  logAudit({
    labId: existing.lab_id,
    user: req.user,
    action: 'UPDATE_INVENTORY_ITEM',
    entityType: 'inventory_item',
    entityId: itemId,
    details: `Updated details for "${name || existing.name}".`,
  });

  const updated = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(itemId);
  return res.json({ message: 'Inventory item updated.', item: formatItem(updated) });
});

router.patch('/:id/toggle-active', authenticate, requireRole('instructor'), (req, res) => {
  const itemId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(itemId);
  if (!existing) return res.status(404).json({ error: 'Item not found.' });
  if (!getInstructorMembership(req.user.id, existing.lab_id)) {
    return res.status(403).json({ error: 'Not authorized for this laboratory.' });
  }

  const nextActive = existing.is_active ? 0 : 1;
  db.prepare(`UPDATE inventory_items SET is_active = ?, updated_at = datetime('now') WHERE id = ?`).run(
    nextActive,
    itemId
  );

  logAudit({
    labId: existing.lab_id,
    user: req.user,
    action: nextActive ? 'REACTIVATE_ITEM' : 'DEACTIVATE_ITEM',
    entityType: 'inventory_item',
    entityId: itemId,
    details: `${nextActive ? 'Reactivated' : 'Deactivated'} "${existing.name}".`,
  });

  return res.json({ message: nextActive ? 'Item reactivated.' : 'Item deactivated.', is_active: Boolean(nextActive) });
});

router.post('/:id/adjust', authenticate, requireRole('instructor'), (req, res) => {
  const itemId = Number(req.params.id);
  const { adjustment_type, quantity, reason } = req.body;
  const qty = Number(quantity);

  if (!['Receiving', 'Disposal', 'Write-off', 'Correction'].includes(adjustment_type)) {
    return res.status(400).json({ error: 'Invalid adjustment type.' });
  }
  if (!qty || qty <= 0) return res.status(400).json({ error: 'Adjustment quantity must be greater than zero.' });
  if (!reason || !String(reason).trim()) {
    return res.status(400).json({ error: 'A reason is required for all stock adjustments.' });
  }

  const item = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(itemId);
  if (!item) return res.status(404).json({ error: 'Item not found.' });
  if (!getInstructorMembership(req.user.id, item.lab_id)) {
    return res.status(403).json({ error: 'Not authorized for this laboratory.' });
  }

  const isAddition = adjustment_type === 'Receiving';
  const delta = isAddition ? qty : -qty;

  if (!isAddition && Number(item.available_qty) < qty) {
    return res.status(400).json({ error: `Cannot deduct ${qty} ${item.unit}. Only ${item.available_qty} available.` });
  }

  const newTotal = Math.max(0, Number(item.total_qty) + delta);
  const newAvail = Math.max(0, Number(item.available_qty) + delta);

  runTransaction(() => {
    db.prepare(`UPDATE inventory_items SET total_qty = ?, available_qty = ?, updated_at = datetime('now') WHERE id = ?`).run(
      newTotal,
      newAvail,
      itemId
    );
    db.prepare(
      `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, performed_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(itemId, item.lab_id, adjustment_type, delta, Number(item.available_qty), newAvail, reason.trim(), req.user.id);

    logAudit({
      labId: item.lab_id,
      user: req.user,
      action: 'STOCK_ADJUSTMENT',
      entityType: 'inventory_item',
      entityId: itemId,
      details: `${adjustment_type} (${delta > 0 ? '+' : ''}${delta} ${item.unit}) on "${item.name}". Reason: ${reason.trim()}`,
    });
  });

  const updated = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(itemId);
  return res.json({ message: 'Stock adjustment recorded.', item: formatItem(updated) });
});

router.post('/reconcile', authenticate, requireRole('instructor'), (req, res) => {
  const { lab_id, entries, reason } = req.body;
  const labId = Number(lab_id);
  if (!getInstructorMembership(req.user.id, labId)) {
    return res.status(403).json({ error: 'Not authorized for this laboratory.' });
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: 'At least one item count entry is required.' });
  }
  const note = String(reason || 'Physical inventory count reconciliation').trim();

  const summary = [];
  runTransaction(() => {
    for (const entry of entries) {
      const item = db.prepare('SELECT * FROM inventory_items WHERE id = ? AND lab_id = ?').get(Number(entry.item_id), labId);
      if (!item) continue;

      const physicalAvail = Number(entry.physical_qty);
      if (isNaN(physicalAvail) || physicalAvail < 0) continue;

      const prevAvail = Number(item.available_qty);
      const variance = physicalAvail - prevAvail;
      if (variance === 0) continue;

      const newTotal = Math.max(physicalAvail, Number(item.total_qty) + variance);
      db.prepare(`UPDATE inventory_items SET available_qty = ?, total_qty = ?, updated_at = datetime('now') WHERE id = ?`).run(
        physicalAvail,
        newTotal,
        item.id
      );

      db.prepare(
        `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, performed_by)
         VALUES (?, ?, 'Reconciliation', ?, ?, ?, ?, ?)`
      ).run(item.id, labId, variance, prevAvail, physicalAvail, note, req.user.id);

      summary.push({ item_id: item.id, name: item.name, previous: prevAvail, counted: physicalAvail, variance });
    }

    if (summary.length > 0) {
      logAudit({
        labId,
        user: req.user,
        action: 'PHYSICAL_RECONCILIATION',
        entityType: 'laboratory',
        entityId: labId,
        details: `Reconciled ${summary.length} item(s). Notes: ${note}`,
      });
    }
  });

  return res.json({
    message:
      summary.length > 0
        ? `Reconciled ${summary.length} item(s) successfully.`
        : 'All counted items already matched system quantities.',
    reconciled: summary,
  });
});

router.post('/import', authenticate, requireRole('instructor'), memoryUpload.single('file'), (req, res) => {
  try {
    const labId = Number(req.body.lab_id);
    if (!getInstructorMembership(req.user.id, labId)) {
      return res.status(403).json({ error: 'Not authorized for this laboratory.' });
    }
    if (!req.file) return res.status(400).json({ error: 'Please upload a CSV or Excel (.xlsx) file.' });

    const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });
    if (!rows.length) return res.status(400).json({ error: 'The uploaded file has no data rows.' });

    let importedCount = 0;
    const errors = [];

    runTransaction(() => {
      rows.forEach((raw, idx) => {
        const norm = {};
        for (const [k, v] of Object.entries(raw)) {
          norm[String(k).trim().toLowerCase().replace(/\s+/g, '_')] = v;
        }
        const name = String(norm.name || norm.item_name || '').trim();
        const typeRaw = String(norm.item_type || norm.type || 'equipment').trim().toLowerCase();
        const itemType = typeRaw.startsWith('con') ? 'consumable' : 'equipment';
        const category = String(norm.category || 'General').trim();
        const qty = Number(norm.total_qty ?? norm.quantity ?? norm.stock ?? 0);

        if (!name || isNaN(qty) || qty < 0) {
          errors.push(`Row ${idx + 2}: Invalid name or quantity.`);
          return;
        }

        const info = db
          .prepare(
            `INSERT INTO inventory_items (
              lab_id, item_type, name, category, description, total_qty, available_qty,
              unit, reorder_level, condition, storage_location, serial_number,
              expiry_date, lot_number, safety_note, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            labId,
            itemType,
            name,
            category,
            String(norm.description || '').trim(),
            qty,
            qty,
            String(norm.unit || 'pcs').trim(),
            Number(norm.reorder_level ?? 5) || 5,
            ['Good', 'Fair', 'Needs Repair', 'Damaged', 'Unavailable'].includes(norm.condition) ? norm.condition : 'Good',
            String(norm.storage_location || norm.location || '').trim(),
            String(norm.serial_number || norm.property_number || '').trim(),
            itemType === 'consumable' && norm.expiry_date ? String(norm.expiry_date).trim() : null,
            String(norm.lot_number || '').trim(),
            String(norm.safety_note || '').trim(),
            req.user.id
          );

        db.prepare(
          `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, performed_by)
           VALUES (?, ?, 'CSV Import', ?, 0, ?, ?, ?)`
        ).run(Number(info.lastInsertRowid), labId, qty, qty, `Imported from ${req.file.originalname}`, req.user.id);

        importedCount++;
      });

      if (importedCount > 0) {
        logAudit({
          labId,
          user: req.user,
          action: 'IMPORT_INVENTORY',
          entityType: 'laboratory',
          entityId: labId,
          details: `Imported ${importedCount} item(s) from ${req.file.originalname}.`,
        });
      }
    });

    return res.json({ message: `Successfully imported ${importedCount} item(s).`, imported_count: importedCount, errors });
  } catch (err) {
    console.error('Import error:', err);
    return res.status(500).json({ error: 'Failed to parse or import file.' });
  }
});

router.post('/:id/attachments', authenticate, requireRole('instructor'), upload.single('file'), (req, res) => {
  const itemId = Number(req.params.id);
  const item = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(itemId);
  if (!item) return res.status(404).json({ error: 'Item not found.' });
  if (!getInstructorMembership(req.user.id, item.lab_id)) {
    return res.status(403).json({ error: 'Not authorized for this laboratory.' });
  }
  if (!req.file) return res.status(400).json({ error: 'File upload is required.' });

  const title = String(req.body.title || req.file.originalname).trim();
  const docType = String(req.body.doc_type || 'Manual').trim();

  const info = db
    .prepare(
      `INSERT INTO item_attachments (item_id, lab_id, title, doc_type, file_name, file_path, mime_type, file_size, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(itemId, item.lab_id, title, docType, req.file.originalname, `/uploads/${req.file.filename}`, req.file.mimetype, req.file.size, req.user.id);

  logAudit({
    labId: item.lab_id,
    user: req.user,
    action: 'UPLOAD_ATTACHMENT',
    entityType: 'inventory_item',
    entityId: itemId,
    details: `Uploaded ${docType}: "${title}" for "${item.name}".`,
  });

  const attachment = db.prepare('SELECT * FROM item_attachments WHERE id = ?').get(info.lastInsertRowid);
  return res.status(201).json({ message: 'Attachment uploaded.', attachment });
});

router.delete('/:id/attachments/:attId', authenticate, requireRole('instructor'), (req, res) => {
  const att = db.prepare('SELECT * FROM item_attachments WHERE id = ? AND item_id = ?').get(Number(req.params.attId), Number(req.params.id));
  if (!att) return res.status(404).json({ error: 'Attachment not found.' });
  if (!getInstructorMembership(req.user.id, att.lab_id)) {
    return res.status(403).json({ error: 'Not authorized for this laboratory.' });
  }

  db.prepare('DELETE FROM item_attachments WHERE id = ?').run(att.id);
  const fullPath = path.join(uploadsDir, path.basename(att.file_path));
  if (fs.existsSync(fullPath)) {
    try {
      fs.unlinkSync(fullPath);
    } catch (_) { }
  }

  return res.json({ message: 'Attachment removed.' });
});

module.exports = router;
