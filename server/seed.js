const { db, runTransaction, initSchema } = require('./db');

async function seedDatabase(force = false) {
  await initSchema();

  const existingLabs = await db.get('SELECT COUNT(*) AS cnt FROM laboratories');
  if (!force && Number(existingLabs?.cnt || 0) > 0) {
    return false;
  }

  console.log('Seeding 7 CHMSU Laboratories & Inventory Catalog (no test accounts)...');

  await runTransaction(async () => {
    if (db.isPostgres) {
      await db.get('SELECT pg_advisory_xact_lock(72839104)');
    }
    const recheck = await db.get('SELECT COUNT(*) AS cnt FROM laboratories');
    if (!force && Number(recheck?.cnt || 0) > 0) {
      return;
    }

    const createLab = async (lab) => {
      const existing = await db.get('SELECT id FROM laboratories WHERE code = ?', lab.code);
      if (existing) return existing.id;

      const info = await db.run(
        `INSERT INTO laboratories (
          name, code, building, room, lab_type, department, description,
          operating_open, operating_close, return_buffer_minutes,
          pickup_window_before_minutes, pickup_grace_minutes, max_qty_per_request, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        lab.name,
        lab.code,
        lab.building,
        lab.room,
        lab.lab_type,
        lab.department,
        lab.description,
        lab.operating_open || '07:00',
        lab.operating_close || '21:30',
        lab.return_buffer_minutes ?? 15,
        lab.pickup_window_before_minutes ?? 15,
        lab.pickup_grace_minutes ?? 10,
        lab.max_qty_per_request ?? 5
      );
      return Number(info.lastInsertRowid);
    };

    const labComp = await createLab({
      name: 'Computer Laboratory',
      code: 'COMP-LAB',
      building: 'CCS Academic Hall',
      room: 'CCS-201',
      lab_type: 'Computer & IT',
      department: 'College of Computer Studies (CCS)',
      description: 'Laptops, projectors, peripherals, and printing supplies for IT and computing classes.',
      operating_open: '07:30',
      operating_close: '21:00',
    });

    const labChem = await createLab({
      name: 'Chemistry Laboratory',
      code: 'CHEM-LAB',
      building: 'Science & Technology Building',
      room: 'ST-204',
      lab_type: 'Chemistry',
      department: 'College of Arts and Sciences (CAS)',
      description: 'Glassware, analytical balances, burners, and chemical reagents.',
      operating_open: '07:00',
      operating_close: '20:30',
    });

    const labPhys = await createLab({
      name: 'Physics Laboratory',
      code: 'PHYS-LAB',
      building: 'Science & Technology Building',
      room: 'ST-105',
      lab_type: 'Physics',
      department: 'College of Arts and Sciences (CAS)',
      description: 'Measurement tools, electrical meters, stopwatches, and mechanics supplies.',
      operating_open: '07:30',
      operating_close: '21:30',
    });

    const labBio = await createLab({
      name: 'Biology Laboratory',
      code: 'BIO-LAB',
      building: 'Science & Technology Building',
      room: 'ST-208',
      lab_type: 'Biology',
      department: 'College of Arts and Sciences (CAS)',
      description: 'Microscopes, dissecting kits, petri dishes, slides, and biological stains.',
      operating_open: '07:00',
      operating_close: '21:30',
    });

    const labCivil = await createLab({
      name: 'Civil Engineering Laboratory',
      code: 'CE-LAB',
      building: 'Engineering Annex',
      room: 'EA-102',
      lab_type: 'Civil Engineering',
      department: 'College of Engineering (COE)',
      description: 'Surveying instruments, concrete testing molds, sieve sets, and aggregates.',
      operating_open: '07:00',
      operating_close: '20:00',
    });

    const labElec = await createLab({
      name: 'Electronics Laboratory',
      code: 'ELEC-LAB',
      building: 'Engineering Annex',
      room: 'EA-204',
      lab_type: 'Electronics',
      department: 'College of Engineering (COE)',
      description: 'Multimeters, soldering irons, breadboards, and electronic components.',
      operating_open: '07:30',
      operating_close: '21:30',
    });

    const labFood = await createLab({
      name: 'Food / TLE Laboratory',
      code: 'FOOD-LAB',
      building: 'Home Economics & TLE Wing',
      room: 'TLE-101',
      lab_type: 'Food & TLE',
      department: 'College of Industrial Technology (CIT)',
      description: 'Culinary mixing tools, weighing scales, electric mixers, and baking ingredients.',
      operating_open: '07:00',
      operating_close: '19:30',
    });

    const daysFromNow = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

    const addItem = async (labId, type, name, category, qty, unit, extra = {}) => {
      const exists = await db.get('SELECT id FROM inventory_items WHERE lab_id = ? AND name = ?', labId, name);
      if (exists) return exists.id;

      const unavail = extra.unavailable_qty || 0;
      const avail = Math.max(0, qty - unavail);
      const info = await db.run(
        `INSERT INTO inventory_items (
          lab_id, item_type, name, category, description, total_qty, available_qty, unavailable_qty,
          unit, reorder_level, max_qty_override, condition, storage_location, serial_number, expiry_date, lot_number, safety_note, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        labId,
        type,
        name,
        category,
        extra.description || `${name} for ${category.toLowerCase()} activities.`,
        qty,
        avail,
        unavail,
        unit,
        extra.reorder_level ?? Math.max(2, Math.floor(qty * 0.25)),
        extra.max_qty_override ?? null,
        extra.condition || 'Good',
        extra.storage_location || 'Main Cabinet',
        extra.serial_number || '',
        extra.expiry_date || null,
        extra.lot_number || '',
        extra.safety_note || ''
      );
      const id = Number(info.lastInsertRowid);

      await db.run(
        `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, performed_by)
         VALUES (?, ?, 'Initial', ?, 0, ?, 'Initial CHMSU laboratory inventory', NULL)`,
        id,
        labId,
        qty,
        avail
      );

      return id;
    };

    // --- 1. Computer Laboratory (CCS) ---
    await addItem(labComp, 'equipment', 'Mouse', 'Computer Peripherals', 25, 'pcs', { storage_location: 'Cabinet C-1' });
    await addItem(labComp, 'equipment', 'Keyboard', 'Computer Peripherals', 25, 'pcs', { storage_location: 'Cabinet C-1' });
    await addItem(labComp, 'equipment', 'HDMI cable', 'Cables & Adapters', 12, 'pcs', { storage_location: 'Drawer C-2', max_qty_override: 3 });
    await addItem(labComp, 'equipment', 'Projector', 'Presentation Gear', 5, 'unit', { storage_location: 'AV Locker', serial_number: 'CHMSU-COMP-PRJ-01..05', max_qty_override: 2 });
    await addItem(labComp, 'equipment', 'Laptop', 'Computing Devices', 10, 'unit', { storage_location: 'Charging Cart A', serial_number: 'CHMSU-COMP-LAP-01..10', max_qty_override: 2 });
    await addItem(labComp, 'consumable', 'Printer paper', 'Office Supplies', 15, 'ream', { reorder_level: 4, storage_location: 'Shelf C-3', max_qty_override: 3 });
    await addItem(labComp, 'consumable', 'Ink', 'Office Supplies', 8, 'bottle', { reorder_level: 3, storage_location: 'Shelf C-3', max_qty_override: 2 });
    await addItem(labComp, 'consumable', 'Cleaning wipes', 'Maintenance Supplies', 4, 'pack', { reorder_level: 5, storage_location: 'Shelf C-4', max_qty_override: 2 });

    // --- 2. Chemistry Laboratory (CAS) ---
    await addItem(labChem, 'equipment', 'Beaker 250 mL', 'Glassware', 30, 'pcs', { storage_location: 'Glassware Rack A', max_qty_override: 6 });
    await addItem(labChem, 'equipment', 'Test tube set', 'Glassware', 20, 'set', { storage_location: 'Glassware Rack B', max_qty_override: 4 });
    await addItem(labChem, 'equipment', 'Graduated cylinder', 'Glassware', 18, 'pcs', { storage_location: 'Glassware Rack B', max_qty_override: 4 });
    await addItem(labChem, 'equipment', 'Bunsen burner', 'Heating Apparatus', 12, 'unit', { storage_location: 'Cabinet B-1', max_qty_override: 3 });
    await addItem(labChem, 'equipment', 'Digital balance', 'Measuring Instruments', 6, 'unit', { storage_location: 'Bench A-2', serial_number: 'CHMSU-CHEM-BAL-01..06', max_qty_override: 2 });
    await addItem(labChem, 'consumable', 'Filter paper', 'Lab Supplies', 12, 'box', { reorder_level: 3, max_qty_override: 3 });
    await addItem(labChem, 'consumable', 'Litmus paper', 'Indicators', 3, 'pack', { reorder_level: 5, expiry_date: daysFromNow(90), lot_number: 'LOT-LIT-26', max_qty_override: 3 });
    await addItem(labChem, 'consumable', 'Hydrochloric acid', 'Chemical Reagents', 1500, 'mL', { reorder_level: 400, max_qty_override: 250, expiry_date: daysFromNow(20), lot_number: 'LOT-HCL-25', safety_note: 'Corrosive. Wear gloves & goggles; dispense in fume hood.' });
    await addItem(labChem, 'consumable', 'Distilled water', 'Reagents & Solvents', 25, 'L', { reorder_level: 6, max_qty_override: 10 });
    await addItem(labChem, 'consumable', 'Gloves', 'Safety PPE', 10, 'box', { reorder_level: 3, max_qty_override: 3 });

    // --- 3. Physics Laboratory (CAS) ---
    await addItem(labPhys, 'equipment', 'Meter stick', 'Mechanics Tools', 20, 'pcs', { storage_location: 'Wall Rack P-1', max_qty_override: 4 });
    await addItem(labPhys, 'equipment', 'Vernier caliper', 'Precision Measuring', 15, 'pcs', { storage_location: 'Drawer P-2', max_qty_override: 4 });
    await addItem(labPhys, 'equipment', 'Stopwatch', 'Timing Devices', 15, 'pcs', { storage_location: 'Drawer P-3', max_qty_override: 4 });
    await addItem(labPhys, 'equipment', 'Ammeter', 'Electrical Meters', 10, 'unit', { storage_location: 'Cabinet P-4', max_qty_override: 3 });
    await addItem(labPhys, 'equipment', 'Voltmeter', 'Electrical Meters', 10, 'unit', { storage_location: 'Cabinet P-4', max_qty_override: 3 });
    await addItem(labPhys, 'consumable', 'Batteries', 'Power Supplies', 40, 'pcs', { reorder_level: 12, max_qty_override: 20, expiry_date: daysFromNow(180) });
    await addItem(labPhys, 'consumable', 'Ticker tape', 'Mechanics Supplies', 8, 'roll', { reorder_level: 3, max_qty_override: 3 });
    await addItem(labPhys, 'consumable', 'String', 'Mechanics Supplies', 6, 'roll', { reorder_level: 2, max_qty_override: 2 });

    // --- 4. Biology Laboratory (CAS) ---
    await addItem(labBio, 'equipment', 'Microscope', 'Optical Instruments', 10, 'unit', { storage_location: 'Optical Cabinet A', serial_number: 'CHMSU-BIO-MIC-01..10', max_qty_override: 2 });
    await addItem(labBio, 'equipment', 'Dissecting kit', 'Dissection Tools', 15, 'kit', { storage_location: 'Cabinet B-2', max_qty_override: 4 });
    await addItem(labBio, 'equipment', 'Petri dish set', 'Culture Glassware', 20, 'set', { storage_location: 'Shelf B-3', max_qty_override: 5 });
    await addItem(labBio, 'consumable', 'Cover slips', 'Microscopy Supplies', 14, 'box', { reorder_level: 4, max_qty_override: 4 });
    await addItem(labBio, 'consumable', 'Methylene blue stain', 'Biological Stains', 500, 'mL', { reorder_level: 150, max_qty_override: 100, expiry_date: daysFromNow(25), lot_number: 'LOT-MB-25', safety_note: 'Stains skin and clothing. Wear lab coat and gloves.' });
    await addItem(labBio, 'consumable', 'Cotton', 'Lab Supplies', 12, 'pack', { reorder_level: 4, max_qty_override: 4 });
    await addItem(labBio, 'consumable', 'Gloves', 'Safety PPE', 9, 'box', { reorder_level: 3, max_qty_override: 3 });

    // --- 5. Civil Engineering Laboratory (COE) ---
    await addItem(labCivil, 'equipment', 'Measuring tape', 'Surveying Tools', 12, 'pcs', { storage_location: 'Tool Room CE-1', max_qty_override: 3 });
    await addItem(labCivil, 'equipment', 'Surveying level with tripod', 'Surveying Instruments', 5, 'set', { storage_location: 'Instrument Vault', serial_number: 'CHMSU-CE-LVL-01..05', max_qty_override: 2 });
    await addItem(labCivil, 'equipment', 'Concrete cylinder mold', 'Materials Testing', 16, 'pcs', { storage_location: 'Testing Bay 1', max_qty_override: 6 });
    await addItem(labCivil, 'equipment', 'Sieve set', 'Soil & Aggregate Testing', 6, 'set', { storage_location: 'Testing Bay 2', max_qty_override: 2 });
    await addItem(labCivil, 'consumable', 'Cement', 'Construction Materials', 120, 'kg', { reorder_level: 40, max_qty_override: 50 });
    await addItem(labCivil, 'consumable', 'Sand', 'Aggregates', 200, 'kg', { reorder_level: 50, max_qty_override: 50 });
    await addItem(labCivil, 'consumable', 'Gravel', 'Aggregates', 200, 'kg', { reorder_level: 50, max_qty_override: 50 });

    // --- 6. Electronics Laboratory (COE) ---
    await addItem(labElec, 'equipment', 'Multimeter', 'Test Instruments', 15, 'unit', { storage_location: 'Rack E-1', serial_number: 'CHMSU-EL-DMM-01..15', max_qty_override: 3 });
    await addItem(labElec, 'equipment', 'Soldering iron', 'Assembly Tools', 15, 'unit', { storage_location: 'Rack E-2', max_qty_override: 3 });
    await addItem(labElec, 'equipment', 'Breadboard', 'Prototyping Tools', 25, 'pcs', { storage_location: 'Drawer E-1', max_qty_override: 5 });
    await addItem(labElec, 'consumable', 'Solder wire', 'Soldering Supplies', 4, 'roll', { reorder_level: 5, max_qty_override: 3, safety_note: 'Use fume extractor when soldering.' });
    await addItem(labElec, 'consumable', 'LED pack', 'Electronic Components', 18, 'pack', { reorder_level: 5, max_qty_override: 5 });
    await addItem(labElec, 'consumable', 'Resistor pack', 'Electronic Components', 20, 'pack', { reorder_level: 5, max_qty_override: 5 });

    // --- 7. Food / TLE Laboratory (CIT) ---
    await addItem(labFood, 'equipment', 'Mixing bowl set', 'Prep Utensils', 12, 'set', { storage_location: 'Pantry Shelf 1', max_qty_override: 4 });
    await addItem(labFood, 'equipment', 'Weighing scale', 'Measuring Tools', 8, 'unit', { storage_location: 'Pantry Shelf 2', max_qty_override: 2 });
    await addItem(labFood, 'equipment', 'Electric mixer', 'Kitchen Appliances', 6, 'unit', { storage_location: 'Appliance Cabinet', serial_number: 'CHMSU-FD-MXR-01..06', max_qty_override: 2 });
    await addItem(labFood, 'consumable', 'Flour', 'Baking Ingredients', 25, 'kg', { reorder_level: 6, max_qty_override: 10, expiry_date: daysFromNow(45), lot_number: 'LOT-FLR-26' });
    await addItem(labFood, 'consumable', 'Sugar', 'Baking Ingredients', 20, 'kg', { reorder_level: 5, max_qty_override: 10 });
    await addItem(labFood, 'consumable', 'Cooking oil', 'Culinary Supplies', 15, 'L', { reorder_level: 4, max_qty_override: 5, expiry_date: daysFromNow(120) });
  });

  console.log('Seeded 7 CHMSU laboratories and inventory items.');
  return true;
}

if (require.main === module) {
  seedDatabase(true)
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { seedDatabase };
