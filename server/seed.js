const { db, runTransaction } = require('./db');
const { hashPassword } = require('./utils/crypto');
const { recalculateStudentEligibility, syncEquipmentLiveAvailability } = require('./utils/helpers');

function nextDayIso(targetDayName, hhmm) {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const targetIdx = days.indexOf(targetDayName);
  const now = new Date();
  const d = new Date(now);
  const diff = (targetIdx - now.getDay() + 7) % 7 || 7;
  d.setDate(now.getDate() + diff);
  const [h, m] = hhmm.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
}

function seedDatabase(force = false) {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM users').get();
  if (!force && Number(existing.cnt) > 0) {
    return false;
  }

  console.log('Seeding CHMSU Laboratory Inventory & Borrowing Management System (Sample Demo Accounts & 7 Labs)...');

  runTransaction(() => {
    if (force) {
      db.exec(`
        DELETE FROM audit_logs;
        DELETE FROM notifications;
        DELETE FROM student_warnings;
        DELETE FROM repair_records;
        DELETE FROM breakage_records;
        DELETE FROM return_records;
        DELETE FROM borrow_requests;
        DELETE FROM stock_movements;
        DELETE FROM item_attachments;
        DELETE FROM inventory_items;
        DELETE FROM lab_sessions;
        DELETE FROM lab_memberships;
        DELETE FROM laboratories;
        DELETE FROM otp_codes;
        DELETE FROM users;
      `);
    }

    const demoPass = hashPassword('Chmsu@2026');

    // 1. Sample Demo Instructors (Clearly fictional placeholder names — NOT real CHMSU faculty)
    const inst1 = Number(
      db
        .prepare(
          `INSERT INTO users (role, full_name, email, employee_id, department, password_hash, is_verified)
           VALUES ('instructor', 'Sample Instructor A (Demo)', 'instructor.sample1@chmsu.edu.ph', 'EMP-2021-014', 'College of Arts and Sciences (CAS)', ?, 1)`
        )
        .run(demoPass).lastInsertRowid
    );

    const inst2 = Number(
      db
        .prepare(
          `INSERT INTO users (role, full_name, email, employee_id, department, password_hash, is_verified)
           VALUES ('instructor', 'Sample Instructor B (Demo)', 'instructor.sample2@chmsu.edu.ph', 'EMP-2022-039', 'College of Engineering (COE)', ?, 1)`
        )
        .run(demoPass).lastInsertRowid
    );

    const inst3 = Number(
      db
        .prepare(
          `INSERT INTO users (role, full_name, email, employee_id, department, password_hash, is_verified)
           VALUES ('instructor', 'Sample Instructor C (Demo)', 'instructor.sample3@chmsu.edu.ph', 'EMP-2023-088', 'College of Arts and Sciences (CAS)', ?, 1)`
        )
        .run(demoPass).lastInsertRowid
    );

    // 2. Sample Demo Students (8-digit Student ID format like 20240321 — clearly fictional placeholder names)
    const stud1 = Number(
      db
        .prepare(
          `INSERT INTO users (role, full_name, email, student_id, program_section, password_hash, is_verified)
           VALUES ('student', 'Sample Student A (Demo)', 'student.sample1@chmsu.edu.ph', '20240321', 'BSIT 3-A', ?, 1)`
        )
        .run(demoPass).lastInsertRowid
    );

    const stud2 = Number(
      db
        .prepare(
          `INSERT INTO users (role, full_name, email, student_id, program_section, password_hash, is_verified)
           VALUES ('student', 'Sample Student B (Demo)', 'student.sample2@chmsu.edu.ph', '20240118', 'BS Chemistry 2-B', ?, 1)`
        )
        .run(demoPass).lastInsertRowid
    );

    const stud3 = Number(
      db
        .prepare(
          `INSERT INTO users (role, full_name, email, student_id, program_section, password_hash, is_verified)
           VALUES ('student', 'Sample Student C (Demo)', 'student.sample3@chmsu.edu.ph', '20230452', 'BSEE 4-A', ?, 1)`
        )
        .run(demoPass).lastInsertRowid
    );

    // 3. The 7 CHMSU Laboratories (with Operating Hours accommodating night classes + 15m return buffer)
    const createLab = (lab, primaryInst, coInsts = []) => {
      const id = Number(
        db
          .prepare(
            `INSERT INTO laboratories (
              name, code, building, room, lab_type, description,
              operating_open, operating_close, return_buffer_minutes,
              pickup_window_before_minutes, pickup_grace_minutes, max_qty_per_request, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            lab.name,
            lab.code,
            lab.building,
            lab.room,
            lab.lab_type,
            lab.description,
            lab.operating_open || '07:00',
            lab.operating_close || '21:30',
            lab.return_buffer_minutes ?? 15,
            lab.pickup_window_before_minutes ?? 15,
            lab.pickup_grace_minutes ?? 10,
            lab.max_qty_per_request ?? 5,
            primaryInst
          ).lastInsertRowid
      );
      db.prepare(`INSERT INTO lab_memberships (lab_id, instructor_id, role, status, approved_by) VALUES (?, ?, 'primary', 'active', ?)`).run(
        id,
        primaryInst,
        primaryInst
      );
      for (const co of coInsts) {
        db.prepare(`INSERT INTO lab_memberships (lab_id, instructor_id, role, status, approved_by) VALUES (?, ?, 'co_in_charge', 'active', ?)`).run(
          id,
          co,
          primaryInst
        );
      }
      return id;
    };

    const labComp = createLab(
      {
        name: 'Computer Laboratory',
        code: 'COMP-LAB',
        building: 'CCS Academic Hall',
        room: 'CCS-201',
        lab_type: 'Computer & IT',
        description: 'Laptops, projectors, peripherals, and printing supplies for IT and computing classes.',
        operating_open: '07:30',
        operating_close: '21:00',
      },
      inst2,
      [inst1]
    );

    const labChem = createLab(
      {
        name: 'Chemistry Laboratory',
        code: 'CHEM-LAB',
        building: 'Science & Technology Building',
        room: 'ST-204',
        lab_type: 'Chemistry',
        description: 'Glassware, analytical balances, burners, and chemical reagents.',
        operating_open: '07:00',
        operating_close: '20:30',
      },
      inst1,
      [inst3]
    );

    const labPhys = createLab(
      {
        name: 'Physics Laboratory',
        code: 'PHYS-LAB',
        building: 'Science & Technology Building',
        room: 'ST-105',
        lab_type: 'Physics',
        description: 'Measurement tools, electrical meters, stopwatches, and mechanics supplies.',
        operating_open: '07:30',
        operating_close: '21:30',
      },
      inst2,
      [inst1]
    );

    const labBio = createLab(
      {
        name: 'Biology Laboratory',
        code: 'BIO-LAB',
        building: 'Science & Technology Building',
        room: 'ST-208',
        lab_type: 'Biology',
        description: 'Microscopes, dissecting kits, petri dishes, slides, and biological stains.',
        operating_open: '07:00',
        operating_close: '21:30',
      },
      inst1,
      [inst3]
    );

    const labCivil = createLab(
      {
        name: 'Civil Engineering Laboratory',
        code: 'CE-LAB',
        building: 'Engineering Annex',
        room: 'EA-102',
        lab_type: 'Civil Engineering',
        description: 'Surveying instruments, concrete testing molds, sieve sets, and aggregates.',
        operating_open: '07:00',
        operating_close: '20:00',
      },
      inst2
    );

    const labElec = createLab(
      {
        name: 'Electronics Laboratory',
        code: 'ELEC-LAB',
        building: 'Engineering Annex',
        room: 'EA-204',
        lab_type: 'Electronics',
        description: 'Multimeters, soldering irons, breadboards, and electronic components.',
        operating_open: '07:30',
        operating_close: '21:30',
      },
      inst2
    );

    const labFood = createLab(
      {
        name: 'Food / TLE Laboratory',
        code: 'FOOD-LAB',
        building: 'Home Economics & TLE Wing',
        room: 'TLE-101',
        lab_type: 'Food & TLE',
        description: 'Culinary mixing tools, weighing scales, electric mixers, and baking ingredients.',
        operating_open: '07:00',
        operating_close: '19:30',
      },
      inst1,
      [inst3]
    );

    // Pending join request for Sample Instructor C to Physics Laboratory
    db.prepare(
      `INSERT INTO lab_memberships (lab_id, instructor_id, role, status, request_note) VALUES (?, ?, 'co_in_charge', 'pending', ?)`
    ).run(labPhys, inst3, 'Handling evening Physics 101 lab sessions this semester.');

    // 4. Lab Sessions (All satisfy end_time + 15m buffer <= operating_close!)
    const addSession = (labId, subject, section, day, start, end, instructorId) =>
      Number(
        db
          .prepare(
            `INSERT INTO lab_sessions (lab_id, subject, section, day_of_week, start_time, end_time, instructor_id)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(labId, subject, section, day, start, end, instructorId).lastInsertRowid
      );

    const sesPhysNight = addSession(labPhys, 'Physics 101', 'BSEE 2-A', 'Monday', '18:00', '21:00', inst2);
    addSession(labPhys, 'Physics 102', 'BSIT 2-B', 'Wednesday', '09:00', '12:00', inst2);

    addSession(labBio, 'Biology 101 (Morning)', 'BS Biology 1-A', 'Monday', '08:00', '11:00', inst1);
    const sesBioNight = addSession(labBio, 'Biology 102 (Evening)', 'BS Biology 2-A', 'Monday', '18:00', '21:00', inst1);

    const sesCompNight = addSession(labComp, 'IT 301 Systems Integration', 'BSIT 3-A', 'Tuesday', '17:30', '20:30', inst2);
    addSession(labComp, 'CS 102 Programming Lab', 'BSCS 1-A', 'Thursday', '08:00', '11:00', inst2);

    const sesChem = addSession(labChem, 'Chem 102 Analytical Chemistry', 'BS Chemistry 2-B', 'Tuesday', '13:00', '16:00', inst1);
    addSession(labChem, 'Chem 101 General Chemistry', 'BS Chemistry 1-A', 'Friday', '17:00', '20:00', inst1);

    addSession(labCivil, 'CE 201 Surveying Lab', 'BSCE 2-A', 'Wednesday', '08:00', '11:00', inst2);
    addSession(labCivil, 'CE 304 Materials Testing', 'BSCE 3-A', 'Friday', '14:00', '17:00', inst2);

    addSession(labElec, 'ECE 201 Basic Electronics', 'BSECE 2-A', 'Thursday', '18:00', '21:00', inst2);
    addSession(labFood, 'TLE 105 Baking & Pastry Arts', 'BSEd-Science 2-A', 'Wednesday', '13:00', '16:00', inst1);

    // 5. Exact Equipment & Consumables with Realistic Per-Item Max Qty Overrides!
    const daysFromNow = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

    const addItem = (labId, type, name, category, qty, unit, extra = {}, createdBy = inst1) => {
      const unavail = extra.unavailable_qty || 0;
      const avail = Math.max(0, qty - unavail);
      const id = Number(
        db
          .prepare(
            `INSERT INTO inventory_items (
              lab_id, item_type, name, category, description, total_qty, available_qty, unavailable_qty,
              unit, reorder_level, max_qty_override, condition, storage_location, serial_number, expiry_date, lot_number, safety_note, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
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
            extra.safety_note || '',
            createdBy
          ).lastInsertRowid
      );

      db.prepare(
        `INSERT INTO stock_movements (item_id, lab_id, movement_type, qty_change, previous_qty, new_qty, reason, performed_by)
         VALUES (?, ?, 'Initial', ?, 0, ?, 'Initial CHMSU laboratory inventory', ?)`
      ).run(id, labId, qty, avail, createdBy);

      return id;
    };

    // --- 1. Computer Laboratory ---
    addItem(labComp, 'equipment', 'Mouse', 'Computer Peripherals', 25, 'pcs', { storage_location: 'Cabinet C-1' }, inst2);
    addItem(labComp, 'equipment', 'Keyboard', 'Computer Peripherals', 25, 'pcs', { storage_location: 'Cabinet C-1' }, inst2);
    addItem(labComp, 'equipment', 'HDMI cable', 'Cables & Adapters', 12, 'pcs', { storage_location: 'Drawer C-2', max_qty_override: 3 }, inst2);
    addItem(labComp, 'equipment', 'Projector', 'Presentation Gear', 5, 'unit', { storage_location: 'AV Locker', serial_number: 'CHMSU-COMP-PRJ-01..05', max_qty_override: 2 }, inst2);
    const itemLaptop = addItem(labComp, 'equipment', 'Laptop', 'Computing Devices', 10, 'unit', { storage_location: 'Charging Cart A', serial_number: 'CHMSU-COMP-LAP-01..10', max_qty_override: 2 }, inst2);
    addItem(labComp, 'consumable', 'Printer paper', 'Office Supplies', 15, 'ream', { reorder_level: 4, storage_location: 'Shelf C-3', max_qty_override: 3 }, inst2);
    addItem(labComp, 'consumable', 'Ink', 'Office Supplies', 8, 'bottle', { reorder_level: 3, storage_location: 'Shelf C-3', max_qty_override: 2 }, inst2);
    addItem(labComp, 'consumable', 'Cleaning wipes', 'Maintenance Supplies', 4, 'pack', { reorder_level: 5, storage_location: 'Shelf C-4', max_qty_override: 2 }, inst2);

    // --- 2. Chemistry Laboratory ---
    addItem(labChem, 'equipment', 'Beaker 250 mL', 'Glassware', 30, 'pcs', { storage_location: 'Glassware Rack A', max_qty_override: 6 }, inst1);
    addItem(labChem, 'equipment', 'Test tube set', 'Glassware', 20, 'set', { storage_location: 'Glassware Rack B', max_qty_override: 4 }, inst1);
    addItem(labChem, 'equipment', 'Graduated cylinder', 'Glassware', 18, 'pcs', { storage_location: 'Glassware Rack B', max_qty_override: 4 }, inst1);
    addItem(labChem, 'equipment', 'Bunsen burner', 'Heating Apparatus', 12, 'unit', { storage_location: 'Cabinet B-1', max_qty_override: 3 }, inst1);
    const itemDigitalBalance = addItem(labChem, 'equipment', 'Digital balance', 'Measuring Instruments', 6, 'unit', { storage_location: 'Bench A-2', serial_number: 'CHMSU-CHEM-BAL-01..06', max_qty_override: 2 }, inst1);
    addItem(labChem, 'consumable', 'Filter paper', 'Lab Supplies', 12, 'box', { reorder_level: 3, max_qty_override: 3 }, inst1);
    addItem(labChem, 'consumable', 'Litmus paper', 'Indicators', 3, 'pack', { reorder_level: 5, expiry_date: daysFromNow(90), lot_number: 'LOT-LIT-26', max_qty_override: 3 }, inst1);
    const itemHcl = addItem(labChem, 'consumable', 'Hydrochloric acid', 'Chemical Reagents', 1500, 'mL', { reorder_level: 400, max_qty_override: 250, expiry_date: daysFromNow(20), lot_number: 'LOT-HCL-25', safety_note: 'Corrosive. Wear gloves & goggles; dispense in fume hood.' }, inst1);
    addItem(labChem, 'consumable', 'Distilled water', 'Reagents & Solvents', 25, 'L', { reorder_level: 6, max_qty_override: 10 }, inst1);
    addItem(labChem, 'consumable', 'Gloves', 'Safety PPE', 10, 'box', { reorder_level: 3, max_qty_override: 3 }, inst1);

    // --- 3. Physics Laboratory ---
    addItem(labPhys, 'equipment', 'Meter stick', 'Mechanics Tools', 20, 'pcs', { storage_location: 'Wall Rack P-1', max_qty_override: 4 }, inst2);
    addItem(labPhys, 'equipment', 'Vernier caliper', 'Precision Measuring', 15, 'pcs', { storage_location: 'Drawer P-2', max_qty_override: 4 }, inst2);
    addItem(labPhys, 'equipment', 'Stopwatch', 'Timing Devices', 15, 'pcs', { storage_location: 'Drawer P-3', max_qty_override: 4 }, inst2);
    const itemAmmeter = addItem(labPhys, 'equipment', 'Ammeter', 'Electrical Meters', 10, 'unit', { storage_location: 'Cabinet P-4', max_qty_override: 3 }, inst2);
    addItem(labPhys, 'equipment', 'Voltmeter', 'Electrical Meters', 10, 'unit', { storage_location: 'Cabinet P-4', max_qty_override: 3 }, inst2);
    addItem(labPhys, 'consumable', 'Batteries', 'Power Supplies', 40, 'pcs', { reorder_level: 12, max_qty_override: 20, expiry_date: daysFromNow(180) }, inst2);
    addItem(labPhys, 'consumable', 'Ticker tape', 'Mechanics Supplies', 8, 'roll', { reorder_level: 3, max_qty_override: 3 }, inst2);
    addItem(labPhys, 'consumable', 'String', 'Mechanics Supplies', 6, 'roll', { reorder_level: 2, max_qty_override: 2 }, inst2);

    // --- 4. Biology Laboratory ---
    const itemMicroscope = addItem(labBio, 'equipment', 'Microscope', 'Optical Instruments', 10, 'unit', { storage_location: 'Optical Cabinet A', serial_number: 'CHMSU-BIO-MIC-01..10', max_qty_override: 2 }, inst1);
    addItem(labBio, 'equipment', 'Dissecting kit', 'Dissection Tools', 15, 'kit', { storage_location: 'Cabinet B-2', max_qty_override: 4 }, inst1);
    addItem(labBio, 'equipment', 'Petri dish set', 'Culture Glassware', 20, 'set', { storage_location: 'Shelf B-3', max_qty_override: 5 }, inst1);
    addItem(labBio, 'consumable', 'Cover slips', 'Microscopy Supplies', 14, 'box', { reorder_level: 4, max_qty_override: 4 }, inst1);
    addItem(labBio, 'consumable', 'Methylene blue stain', 'Biological Stains', 500, 'mL', { reorder_level: 150, max_qty_override: 100, expiry_date: daysFromNow(25), lot_number: 'LOT-MB-25', safety_note: 'Stains skin and clothing. Wear lab coat and gloves.' }, inst1);
    addItem(labBio, 'consumable', 'Cotton', 'Lab Supplies', 12, 'pack', { reorder_level: 4, max_qty_override: 4 }, inst1);
    addItem(labBio, 'consumable', 'Gloves', 'Safety PPE', 9, 'box', { reorder_level: 3, max_qty_override: 3 }, inst1);

    // --- 5. Civil Engineering Laboratory ---
    addItem(labCivil, 'equipment', 'Measuring tape', 'Surveying Tools', 12, 'pcs', { storage_location: 'Tool Room CE-1', max_qty_override: 3 }, inst2);
    addItem(labCivil, 'equipment', 'Surveying level with tripod', 'Surveying Instruments', 5, 'set', { storage_location: 'Instrument Vault', serial_number: 'CHMSU-CE-LVL-01..05', max_qty_override: 2 }, inst2);
    addItem(labCivil, 'equipment', 'Concrete cylinder mold', 'Materials Testing', 16, 'pcs', { storage_location: 'Testing Bay 1', max_qty_override: 6 }, inst2);
    addItem(labCivil, 'equipment', 'Sieve set', 'Soil & Aggregate Testing', 6, 'set', { storage_location: 'Testing Bay 2', max_qty_override: 2 }, inst2);
    addItem(labCivil, 'consumable', 'Cement', 'Construction Materials', 120, 'kg', { reorder_level: 40, max_qty_override: 50 }, inst2);
    addItem(labCivil, 'consumable', 'Sand', 'Aggregates', 200, 'kg', { reorder_level: 50, max_qty_override: 50 }, inst2);
    addItem(labCivil, 'consumable', 'Gravel', 'Aggregates', 200, 'kg', { reorder_level: 50, max_qty_override: 50 }, inst2);

    // --- 6. Electronics Laboratory ---
    const itemMultimeter = addItem(labElec, 'equipment', 'Multimeter', 'Test Instruments', 15, 'unit', { storage_location: 'Rack E-1', serial_number: 'CHMSU-EL-DMM-01..15', max_qty_override: 3 }, inst2);
    addItem(labElec, 'equipment', 'Soldering iron', 'Assembly Tools', 15, 'unit', { storage_location: 'Rack E-2', max_qty_override: 3 }, inst2);
    addItem(labElec, 'equipment', 'Breadboard', 'Prototyping Tools', 25, 'pcs', { storage_location: 'Drawer E-1', max_qty_override: 5 }, inst2);
    addItem(labElec, 'consumable', 'Solder wire', 'Soldering Supplies', 4, 'roll', { reorder_level: 5, max_qty_override: 3, safety_note: 'Use fume extractor when soldering.' }, inst2);
    addItem(labElec, 'consumable', 'LED pack', 'Electronic Components', 18, 'pack', { reorder_level: 5, max_qty_override: 5 }, inst2);
    addItem(labElec, 'consumable', 'Resistor pack', 'Electronic Components', 20, 'pack', { reorder_level: 5, max_qty_override: 5 }, inst2);

    // --- 7. Food / TLE Laboratory ---
    addItem(labFood, 'equipment', 'Mixing bowl set', 'Prep Utensils', 12, 'set', { storage_location: 'Pantry Shelf 1', max_qty_override: 4 }, inst1);
    addItem(labFood, 'equipment', 'Weighing scale', 'Measuring Tools', 8, 'unit', { storage_location: 'Pantry Shelf 2', max_qty_override: 2 }, inst1);
    addItem(labFood, 'equipment', 'Electric mixer', 'Kitchen Appliances', 6, 'unit', { storage_location: 'Appliance Cabinet', serial_number: 'CHMSU-FD-MXR-01..06', max_qty_override: 2 }, inst1);
    addItem(labFood, 'consumable', 'Flour', 'Baking Ingredients', 25, 'kg', { reorder_level: 6, max_qty_override: 10, expiry_date: daysFromNow(45), lot_number: 'LOT-FLR-26' }, inst1);
    addItem(labFood, 'consumable', 'Sugar', 'Baking Ingredients', 20, 'kg', { reorder_level: 5, max_qty_override: 10 }, inst1);
    addItem(labFood, 'consumable', 'Cooking oil', 'Culinary Supplies', 15, 'L', { reorder_level: 4, max_qty_override: 5, expiry_date: daysFromNow(120) }, inst1);

    // 6. Schedule-Based Sample Requests
    const monNightStart = nextDayIso('Monday', '18:00');
    const monNightEnd = nextDayIso('Monday', '21:00');
    const monNightDeadline = new Date(new Date(monNightEnd).getTime() + 15 * 60000).toISOString();
    const monNightOpens = new Date(new Date(monNightStart).getTime() - 15 * 60000).toISOString();
    const monNightExpires = new Date(new Date(monNightStart).getTime() + 10 * 60000).toISOString();

    db.prepare(
      `INSERT INTO borrow_requests (
        request_code, lab_id, item_id, student_id_fk, request_type, quantity, purpose,
        is_group_request, group_section, group_subject, session_id, session_label,
        window_start, window_end, pickup_opens_at, scheduled_pickup, return_deadline_at, pickup_expires_at,
        status, handled_by, handled_by_name, handled_at
      ) VALUES ('REQ-2026-2001', ?, ?, ?, 'equipment', 8, 'Evening Microscopy Group Activity',
                1, 'BS Biology 2-A', 'Biology 102 (Evening)', ?, 'Biology 102 (Evening) • BS Biology 2-A (Mon 18:00–21:00)',
                ?, ?, ?, ?, ?, ?, 'Approved', ?, 'Sample Instructor A (Demo)', datetime('now', '-30 minutes'))`
    ).run(
      labBio,
      itemMicroscope,
      stud2,
      sesBioNight,
      monNightStart,
      monNightEnd,
      monNightOpens,
      monNightStart,
      monNightDeadline,
      monNightExpires,
      inst1
    );

    db.prepare(
      `INSERT INTO borrow_requests (
        request_code, lab_id, item_id, student_id_fk, request_type, quantity, purpose,
        is_group_request, group_section, group_subject, session_id, session_label,
        window_start, window_end, pickup_opens_at, scheduled_pickup, return_deadline_at, status, created_at
      ) VALUES ('REQ-2026-2002', ?, ?, ?, 'equipment', 2, 'Ohm Law Night Lab Experiment',
                1, 'BSEE 2-A', 'Physics 101', ?, 'Physics 101 • BSEE 2-A (Mon 18:00–21:00)',
                ?, ?, ?, ?, ?, 'Pending', datetime('now', '-25 minutes'))`
    ).run(labPhys, itemAmmeter, stud1, sesPhysNight, monNightStart, monNightEnd, monNightOpens, monNightStart, monNightDeadline);

    db.prepare(
      `INSERT INTO borrow_requests (
        request_code, lab_id, item_id, student_id_fk, request_type, quantity, purpose,
        session_id, session_label, window_start, window_end, pickup_opens_at, scheduled_pickup, return_deadline_at, status, created_at
      ) VALUES ('REQ-2026-2003', ?, ?, ?, 'equipment', 2, 'Series-Parallel Current Lab',
                ?, 'Physics 101 • BSEE 2-A (Mon 18:00–21:00)',
                ?, ?, ?, ?, ?, 'Pending', datetime('now', '-10 minutes'))`
    ).run(labPhys, itemAmmeter, stud2, sesPhysNight, monNightStart, monNightEnd, monNightOpens, monNightStart, monNightDeadline);

    db.prepare(
      `INSERT INTO borrow_requests (
        request_code, lab_id, item_id, student_id_fk, request_type, quantity, purpose,
        session_id, session_label, scheduled_pickup, status, created_at
      ) VALUES ('REQ-2026-2004', ?, ?, ?, 'consumable', 100, 'Titration Lab Activity',
                ?, 'Chem 102 Analytical Chemistry • BS Chemistry 2-B (Tue 13:00–16:00)', datetime('now'), 'Pending', datetime('now', '-12 minutes'))`
    ).run(labChem, itemHcl, stud2, sesChem);

    const nowMinus1h = new Date(Date.now() - 3600000).toISOString();
    const nowPlus3h = new Date(Date.now() + 3 * 3600000).toISOString();
    db.prepare(
      `INSERT INTO borrow_requests (
        request_code, lab_id, item_id, student_id_fk, request_type, quantity, purpose,
        session_id, session_label, window_start, window_end, scheduled_pickup, return_deadline_at,
        status, student_id_verified, handled_by, handled_by_name, handled_at
      ) VALUES ('REQ-2026-2005', ?, ?, ?, 'equipment', 1, 'Systems Integration Hands-On',
                ?, 'IT 301 Systems Integration • BSIT 3-A (Tue 17:30–20:30)', ?, ?, ?, ?,
                'Released', 1, ?, 'Sample Instructor B (Demo)', datetime('now', '-1 hour'))`
    ).run(labComp, itemLaptop, stud1, sesCompNight, nowMinus1h, nowPlus3h, nowMinus1h, nowPlus3h, inst2);

    const past28h = new Date(Date.now() - 28 * 3600000).toISOString();
    const past24h = new Date(Date.now() - 24 * 3600000).toISOString();
    const overdueReqId = Number(
      db
        .prepare(
          `INSERT INTO borrow_requests (
            request_code, lab_id, item_id, student_id_fk, request_type, quantity, purpose,
            session_label, window_start, window_end, scheduled_pickup, return_deadline_at,
            status, student_id_verified, handled_by, handled_by_name, handled_at
          ) VALUES ('REQ-2026-1988', ?, ?, ?, 'equipment', 1, 'Circuit Continuity Practice',
                    'Individual / Practice Window', ?, ?, ?, ?,
                    'Overdue', 1, ?, 'Sample Instructor B (Demo)', datetime('now', '-28 hours'))`
        )
        .run(labElec, itemMultimeter, stud3, past28h, past24h, past28h, past24h, inst2).lastInsertRowid
    );

    syncEquipmentLiveAvailability(itemLaptop);
    syncEquipmentLiveAvailability(itemMultimeter);

    // 7. Sample Breakage & Repair Record
    const brkId = Number(
      db
        .prepare(
          `INSERT INTO breakage_records (report_code, lab_id, item_id, student_id_fk, quantity, condition, description, status, recorded_by)
           VALUES ('BRK-2026-4102', ?, ?, ?, 1, 'Damaged', 'Digital balance pan sensor uncalibrated after heavy drop.', 'Under Repair', ?)`
        )
        .run(labChem, itemDigitalBalance, stud3, inst1).lastInsertRowid
    );

    db.prepare(
      `INSERT INTO repair_records (repair_code, lab_id, item_id, breakage_id, quantity, issue_description, vendor_or_technician, status, recorded_by)
       VALUES ('REP-2026-8821', ?, ?, ?, 1, 'Recalibrate load cell sensor and replace pan clip.', 'CHMSU Calibration Unit', 'In Progress', ?)`
    ).run(labChem, itemDigitalBalance, brkId, inst1);

    db.prepare(`UPDATE inventory_items SET unavailable_qty = 1 WHERE id = ?`).run(itemDigitalBalance);
    syncEquipmentLiveAvailability(itemDigitalBalance);

    // 8. School-Wide Warnings
    db.prepare(
      `INSERT INTO student_warnings (student_id_fk, lab_id, warning_type, reason, status, issued_by)
       VALUES (?, ?, 'Overdue', 'Returned Vernier caliper 30 minutes past session end buffer.', 'Active', ?)`
    ).run(stud1, labPhys, inst2);

    db.prepare(
      `INSERT INTO student_warnings (student_id_fk, lab_id, request_id, warning_type, reason, status, issued_by)
       VALUES (?, ?, ?, 'Overdue', 'Failed to return Multimeter (REQ-2026-1988) after session end + buffer.', 'Active', ?)`
    ).run(stud3, labElec, overdueReqId, inst2);

    db.prepare(
      `INSERT INTO student_warnings (student_id_fk, lab_id, warning_type, reason, status, issued_by)
       VALUES (?, ?, 'Damage', 'Damaged Digital balance pan sensor (BRK-2026-4102).', 'Active', ?)`
    ).run(stud3, labChem, inst1);

    db.prepare(
      `INSERT INTO student_warnings (student_id_fk, lab_id, warning_type, reason, status, issued_by)
       VALUES (?, ?, 'Overdue', 'Unreturned Projector past evening IT 301 session.', 'Active', ?)`
    ).run(stud3, labComp, inst2);

    recalculateStudentEligibility(stud1);
    recalculateStudentEligibility(stud2);
    recalculateStudentEligibility(stud3);

    // 9. Notifications & Audit Logs
    db.prepare(
      `INSERT INTO notifications (user_id, title, message, category, link)
       VALUES (?, 'Equipment Released', 'Laptop (REQ-2026-2005) was released to you by Sample Instructor B (Demo) for IT 301.', 'pickup', '/student/requests')`
    ).run(stud1);

    db.prepare(
      `INSERT INTO notifications (user_id, title, message, category, link)
       VALUES (?, 'New Lab Join Request', 'Sample Instructor C (Demo) (EMP-2023-088) requested to join Physics Laboratory as Co-in-charge.', 'lab', '/instructor/labs')`
    ).run(inst2);

    db.prepare(
      `INSERT INTO audit_logs (lab_id, user_id, user_name, user_role, action, entity_type, entity_id, details)
       VALUES (?, ?, 'Sample Instructor A (Demo)', 'instructor', 'CREATE_SESSION', 'lab_session', ?, 'Scheduled Biology 102 (Evening) Mon 18:00-21:00 and approved 8 microscopes.')`
    ).run(labBio, inst1, sesBioNight);
  });

  console.log('Seeded 7 CHMSU laboratories with clearly labeled sample demo accounts.');
  return true;
}

if (require.main === module) {
  const force = process.argv.includes('--force');
  seedDatabase(force);
}

module.exports = { seedDatabase };
