const fs = require('fs');
const path = require('path');
const { AsyncLocalStorage } = require('node:async_hooks');
const dotenv = require('dotenv');

// Load local env files when running outside Vercel (server/.env + root .env.local from Vercel)
if (!process.env.VERCEL) {
  const rootEnvLocal = path.join(__dirname, '..', '.env.local');
  const serverEnv = path.join(__dirname, '.env');
  if (fs.existsSync(serverEnv)) dotenv.config({ path: serverEnv });
  if (fs.existsSync(rootEnvLocal)) dotenv.config({ path: rootEnvLocal, override: false });
}

const isVercel = Boolean(process.env.VERCEL);
const uploadsDir = isVercel ? '/tmp/chmsu_uploads' : path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
const isPostgres = Boolean(connectionString);
const txStorage = new AsyncLocalStorage();

let pool = null;
let sqliteDb = null;
let dbPath = null;

if (isPostgres) {
  const { Pool } = require('pg');
  pool = new Pool({
    connectionString,
    max: isVercel ? 5 : 10,
    idleTimeoutMillis: 20000,
    connectionTimeoutMillis: 15000,
  });
  if (isVercel) {
    try {
      const { attachDatabasePool } = require('@vercel/functions');
      if (typeof attachDatabasePool === 'function') {
        attachDatabasePool(pool);
      }
    } catch (_) {
      // optional on non-Fluid runtimes
    }
  }
} else {
  const { DatabaseSync } = require('node:sqlite');
  const dataDir = isVercel ? '/tmp/chmsu_data' : path.join(__dirname, 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  dbPath = path.join(dataDir, 'chmsu_lab.db');
  sqliteDb = new DatabaseSync(dbPath);
  sqliteDb.exec('PRAGMA foreign_keys = ON;');
  sqliteDb.exec('PRAGMA journal_mode = WAL;');
}

/**
 * Translate SQLite-flavored SQL into clean PostgreSQL SQL:
 * - ? -> $1, $2, ... (skipping single-quoted strings)
 * - datetime('now') -> UTC ISO string via to_char
 * - date('now', '+N days') -> (CURRENT_DATE + INTERVAL 'N days')
 * - date(expr) -> (expr)::date
 * - LIKE -> ILIKE
 * - INSERT OR IGNORE INTO -> INSERT INTO ... ON CONFLICT DO NOTHING
 */
function translateToPg(sql, appendReturningId = false) {
  let s = sql;

  const isInsertOrIgnore = /^\s*INSERT\s+OR\s+IGNORE\s+INTO\b/i.test(s);
  if (isInsertOrIgnore) {
    s = s.replace(/^\s*INSERT\s+OR\s+IGNORE\s+INTO\b/i, 'INSERT INTO');
  }

  s = s.replace(/datetime\(\s*'now'\s*\)/gi, `to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`);
  s = s.replace(/date\(\s*'now'\s*,\s*'\+(\d+)\s+days?'\s*\)/gi, `(CURRENT_DATE + INTERVAL '$1 days')`);
  s = s.replace(/date\(\s*'now'\s*,\s*'-(\d+)\s+days?'\s*\)/gi, `(CURRENT_DATE - INTERVAL '$1 days')`);
  s = s.replace(/\bdate\(\s*([^)]+?)\s*\)/gi, '($1)::date');
  s = s.replace(/\bLIKE\b/g, 'ILIKE');

  // Replace ? placeholders outside single-quoted string literals
  let idx = 0;
  let out = '';
  let inSingle = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "'") {
      out += ch;
      if (inSingle && s[i + 1] === "'") {
        out += "'";
        i++;
      } else {
        inSingle = !inSingle;
      }
    } else if (ch === '?' && !inSingle) {
      idx++;
      out += `$${idx}`;
    } else {
      out += ch;
    }
  }
  s = out.trim().replace(/;+$/, '');

  if (isInsertOrIgnore && !/\bON\s+CONFLICT\b/i.test(s)) {
    s += ' ON CONFLICT DO NOTHING';
  }

  if (
    appendReturningId &&
    /^\s*INSERT\s+INTO\b/i.test(s) &&
    !/\bRETURNING\b/i.test(s) &&
    !/^\s*INSERT\s+INTO\s+system_settings\b/i.test(s)
  ) {
    s += ' RETURNING id';
  }

  return s;
}

const db = {
  isPostgres,

  async get(sql, ...params) {
    if (isPostgres) {
      const runner = txStorage.getStore() || pool;
      const pgSql = translateToPg(sql, false);
      const res = await runner.query(pgSql, params);
      return res.rows[0];
    }
    return sqliteDb.prepare(sql).get(...params);
  },

  async all(sql, ...params) {
    if (isPostgres) {
      const runner = txStorage.getStore() || pool;
      const pgSql = translateToPg(sql, false);
      const res = await runner.query(pgSql, params);
      return res.rows;
    }
    return sqliteDb.prepare(sql).all(...params);
  },

  async run(sql, ...params) {
    if (isPostgres) {
      const runner = txStorage.getStore() || pool;
      const pgSql = translateToPg(sql, true);
      const res = await runner.query(pgSql, params);
      return {
        changes: res.rowCount || 0,
        lastInsertRowid: res.rows?.[0]?.id !== undefined ? Number(res.rows[0].id) : 0,
      };
    }
    return sqliteDb.prepare(sql).run(...params);
  },

  async exec(sql) {
    if (isPostgres) {
      const runner = txStorage.getStore() || pool;
      await runner.query(sql);
      return;
    }
    sqliteDb.exec(sql);
  },
};

async function runTransaction(fn) {
  if (isPostgres) {
    // Support nested calls inside an already active transaction
    if (txStorage.getStore()) {
      return await fn();
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await txStorage.run(client, () => fn());
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (_) {}
      throw err;
    } finally {
      client.release();
    }
  }

  sqliteDb.exec('BEGIN IMMEDIATE');
  try {
    const result = await fn();
    sqliteDb.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      sqliteDb.exec('ROLLBACK');
    } catch (_) {}
    throw err;
  }
}

async function initPostgresSchema() {
  const nowExpr = `to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
  const ddlStatements = [
    `CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      role TEXT NOT NULL CHECK (role IN ('student', 'instructor')),
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      student_id TEXT UNIQUE,
      employee_id TEXT UNIQUE,
      program_section TEXT,
      department TEXT,
      password_hash TEXT NOT NULL,
      is_verified INTEGER NOT NULL DEFAULT 0,
      warning_count INTEGER NOT NULL DEFAULT 0,
      eligibility_status TEXT NOT NULL DEFAULT 'Eligible',
      restricted_until TEXT,
      created_at TEXT NOT NULL DEFAULT (${nowExpr}),
      updated_at TEXT NOT NULL DEFAULT (${nowExpr})
    )`,
    `CREATE TABLE IF NOT EXISTS otp_codes (
      id SERIAL PRIMARY KEY,
      email TEXT NOT NULL,
      purpose TEXT NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
      code_hash TEXT NOT NULL,
      plain_preview TEXT,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (${nowExpr})
    )`,
    `CREATE TABLE IF NOT EXISTS laboratories (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      building TEXT NOT NULL,
      room TEXT NOT NULL,
      lab_type TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT 'College of Arts and Sciences (CAS)',
      description TEXT DEFAULT '',
      operating_open TEXT NOT NULL DEFAULT '07:00',
      operating_close TEXT NOT NULL DEFAULT '21:00',
      return_buffer_minutes INTEGER NOT NULL DEFAULT 15,
      pickup_window_before_minutes INTEGER NOT NULL DEFAULT 15,
      pickup_grace_minutes INTEGER NOT NULL DEFAULT 10,
      max_qty_per_request INTEGER NOT NULL DEFAULT 5,
      warning_threshold INTEGER NOT NULL DEFAULT 3,
      ban_threshold INTEGER NOT NULL DEFAULT 5,
      restriction_days INTEGER NOT NULL DEFAULT 7,
      warning_policy_note TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (${nowExpr}),
      updated_at TEXT NOT NULL DEFAULT (${nowExpr})
    )`,
    `CREATE TABLE IF NOT EXISTS lab_memberships (
      id SERIAL PRIMARY KEY,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      instructor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'co_in_charge',
      status TEXT NOT NULL DEFAULT 'active',
      request_note TEXT DEFAULT '',
      approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (${nowExpr}),
      updated_at TEXT NOT NULL DEFAULT (${nowExpr}),
      UNIQUE(lab_id, instructor_id)
    )`,
    `CREATE TABLE IF NOT EXISTS lab_sessions (
      id SERIAL PRIMARY KEY,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      section TEXT NOT NULL,
      day_of_week TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      instructor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (${nowExpr})
    )`,
    `CREATE TABLE IF NOT EXISTS inventory_items (
      id SERIAL PRIMARY KEY,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      item_type TEXT NOT NULL CHECK (item_type IN ('equipment', 'consumable')),
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT DEFAULT '',
      total_qty DOUBLE PRECISION NOT NULL DEFAULT 0,
      available_qty DOUBLE PRECISION NOT NULL DEFAULT 0,
      unavailable_qty DOUBLE PRECISION NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'pcs',
      reorder_level DOUBLE PRECISION NOT NULL DEFAULT 5,
      max_qty_override DOUBLE PRECISION,
      condition TEXT NOT NULL DEFAULT 'Good' CHECK (condition IN ('Good', 'Fair', 'Needs Repair', 'Damaged', 'Unavailable')),
      storage_location TEXT DEFAULT '',
      serial_number TEXT DEFAULT '',
      expiry_date TEXT,
      lot_number TEXT DEFAULT '',
      safety_note TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (${nowExpr}),
      updated_at TEXT NOT NULL DEFAULT (${nowExpr})
    )`,
    `CREATE TABLE IF NOT EXISTS item_attachments (
      id SERIAL PRIMARY KEY,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      doc_type TEXT NOT NULL DEFAULT 'Manual',
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      mime_type TEXT DEFAULT '',
      file_size INTEGER DEFAULT 0,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (${nowExpr})
    )`,
    `CREATE TABLE IF NOT EXISTS stock_movements (
      id SERIAL PRIMARY KEY,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      movement_type TEXT NOT NULL,
      qty_change DOUBLE PRECISION NOT NULL,
      previous_qty DOUBLE PRECISION NOT NULL,
      new_qty DOUBLE PRECISION NOT NULL,
      reason TEXT DEFAULT '',
      reference_id TEXT DEFAULT '',
      performed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (${nowExpr})
    )`,
    `CREATE TABLE IF NOT EXISTS borrow_requests (
      id SERIAL PRIMARY KEY,
      request_code TEXT NOT NULL UNIQUE,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      student_id_fk INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      request_type TEXT NOT NULL CHECK (request_type IN ('equipment', 'consumable')),
      quantity DOUBLE PRECISION NOT NULL,
      returned_qty DOUBLE PRECISION NOT NULL DEFAULT 0,
      purpose TEXT NOT NULL DEFAULT '',
      is_group_request INTEGER NOT NULL DEFAULT 0,
      group_section TEXT DEFAULT '',
      group_subject TEXT DEFAULT '',
      session_id INTEGER REFERENCES lab_sessions(id) ON DELETE SET NULL,
      session_label TEXT DEFAULT '',
      window_start TEXT,
      window_end TEXT,
      pickup_opens_at TEXT,
      scheduled_pickup TEXT,
      return_deadline_at TEXT,
      pickup_expires_at TEXT,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Released', 'Issued', 'Returned', 'Rejected', 'Unreleased', 'Expired', 'Overdue', 'Cancelled')),
      student_id_verified INTEGER NOT NULL DEFAULT 0,
      handled_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      handled_by_name TEXT DEFAULT '',
      handled_at TEXT,
      rejection_reason TEXT DEFAULT '',
      release_notes TEXT DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (${nowExpr}),
      updated_at TEXT NOT NULL DEFAULT (${nowExpr})
    )`,
    `CREATE TABLE IF NOT EXISTS return_records (
      id SERIAL PRIMARY KEY,
      request_id INTEGER NOT NULL REFERENCES borrow_requests(id) ON DELETE CASCADE,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      student_id_fk INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      qty_returned DOUBLE PRECISION NOT NULL,
      condition_on_return TEXT NOT NULL CHECK (condition_on_return IN ('Good', 'Damaged', 'Missing')),
      is_partial INTEGER NOT NULL DEFAULT 0,
      remarks TEXT DEFAULT '',
      processed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (${nowExpr})
    )`,
    `CREATE TABLE IF NOT EXISTS breakage_records (
      id SERIAL PRIMARY KEY,
      report_code TEXT NOT NULL UNIQUE,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      request_id INTEGER REFERENCES borrow_requests(id) ON DELETE SET NULL,
      student_id_fk INTEGER REFERENCES users(id) ON DELETE SET NULL,
      quantity DOUBLE PRECISION NOT NULL DEFAULT 1,
      condition TEXT NOT NULL CHECK (condition IN ('Damaged', 'Missing')),
      incident_date TEXT NOT NULL DEFAULT (${nowExpr}),
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Under Repair', 'Resolved')),
      recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (${nowExpr}),
      updated_at TEXT NOT NULL DEFAULT (${nowExpr})
    )`,
    `CREATE TABLE IF NOT EXISTS repair_records (
      id SERIAL PRIMARY KEY,
      repair_code TEXT NOT NULL UNIQUE,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      breakage_id INTEGER REFERENCES breakage_records(id) ON DELETE SET NULL,
      quantity DOUBLE PRECISION NOT NULL DEFAULT 1,
      issue_description TEXT NOT NULL,
      vendor_or_technician TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'In Progress' CHECK (status IN ('In Progress', 'Completed', 'Unrepairable')),
      started_at TEXT NOT NULL DEFAULT (${nowExpr}),
      completed_at TEXT,
      resolution_notes TEXT DEFAULT '',
      recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (${nowExpr}),
      updated_at TEXT NOT NULL DEFAULT (${nowExpr})
    )`,
    `CREATE TABLE IF NOT EXISTS student_warnings (
      id SERIAL PRIMARY KEY,
      student_id_fk INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      request_id INTEGER REFERENCES borrow_requests(id) ON DELETE SET NULL,
      warning_type TEXT NOT NULL DEFAULT 'Overdue',
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active',
      issued_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      cleared_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      clear_reason TEXT DEFAULT '',
      cleared_at TEXT,
      created_at TEXT NOT NULL DEFAULT (${nowExpr})
    )`,
    `CREATE TABLE IF NOT EXISTS notifications (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'system',
      link TEXT DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (${nowExpr})
    )`,
    `CREATE TABLE IF NOT EXISTS audit_logs (
      id SERIAL PRIMARY KEY,
      lab_id INTEGER REFERENCES laboratories(id) ON DELETE SET NULL,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      details TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (${nowExpr})
    )`,
    `CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (${nowExpr})
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lab_sessions_lab ON lab_sessions(lab_id, is_active)`,
    `CREATE INDEX IF NOT EXISTS idx_inventory_lab ON inventory_items(lab_id, is_active)`,
    `CREATE INDEX IF NOT EXISTS idx_requests_lab_status ON borrow_requests(lab_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_requests_student ON borrow_requests(student_id_fk, status)`,
    `CREATE INDEX IF NOT EXISTS idx_requests_window ON borrow_requests(item_id, status, window_start, window_end)`,
    `CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read)`,
    `CREATE INDEX IF NOT EXISTS idx_audit_lab ON audit_logs(lab_id, created_at)`,
  ];

  for (const stmt of ddlStatements) {
    await pool.query(stmt);
  }
}

function initSqliteSchema() {
  const ensureColumn = (table, column, definition) => {
    const cols = sqliteDb.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some((c) => c.name === column)) {
      sqliteDb.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  };

  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role TEXT NOT NULL CHECK (role IN ('student', 'instructor')),
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      student_id TEXT UNIQUE,
      employee_id TEXT UNIQUE,
      program_section TEXT,
      department TEXT,
      password_hash TEXT NOT NULL,
      is_verified INTEGER NOT NULL DEFAULT 0,
      warning_count INTEGER NOT NULL DEFAULT 0,
      eligibility_status TEXT NOT NULL DEFAULT 'Eligible',
      restricted_until TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS otp_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL COLLATE NOCASE,
      purpose TEXT NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
      code_hash TEXT NOT NULL,
      plain_preview TEXT,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS laboratories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      building TEXT NOT NULL,
      room TEXT NOT NULL,
      lab_type TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT 'College of Arts and Sciences (CAS)',
      description TEXT DEFAULT '',
      operating_open TEXT NOT NULL DEFAULT '07:00',
      operating_close TEXT NOT NULL DEFAULT '21:00',
      return_buffer_minutes INTEGER NOT NULL DEFAULT 15,
      pickup_window_before_minutes INTEGER NOT NULL DEFAULT 15,
      pickup_grace_minutes INTEGER NOT NULL DEFAULT 10,
      max_qty_per_request INTEGER NOT NULL DEFAULT 5,
      warning_threshold INTEGER NOT NULL DEFAULT 3,
      ban_threshold INTEGER NOT NULL DEFAULT 5,
      restriction_days INTEGER NOT NULL DEFAULT 7,
      warning_policy_note TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS lab_memberships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      instructor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'co_in_charge',
      status TEXT NOT NULL DEFAULT 'active',
      request_note TEXT DEFAULT '',
      approved_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(lab_id, instructor_id)
    );
    CREATE TABLE IF NOT EXISTS lab_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      section TEXT NOT NULL,
      day_of_week TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      instructor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS inventory_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      item_type TEXT NOT NULL CHECK (item_type IN ('equipment', 'consumable')),
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT DEFAULT '',
      total_qty REAL NOT NULL DEFAULT 0,
      available_qty REAL NOT NULL DEFAULT 0,
      unavailable_qty REAL NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'pcs',
      reorder_level REAL NOT NULL DEFAULT 5,
      max_qty_override REAL,
      condition TEXT NOT NULL DEFAULT 'Good',
      storage_location TEXT DEFAULT '',
      serial_number TEXT DEFAULT '',
      expiry_date TEXT,
      lot_number TEXT DEFAULT '',
      safety_note TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS item_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      doc_type TEXT NOT NULL DEFAULT 'Manual',
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      mime_type TEXT DEFAULT '',
      file_size INTEGER DEFAULT 0,
      uploaded_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      movement_type TEXT NOT NULL,
      qty_change REAL NOT NULL,
      previous_qty REAL NOT NULL,
      new_qty REAL NOT NULL,
      reason TEXT DEFAULT '',
      reference_id TEXT DEFAULT '',
      performed_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS borrow_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_code TEXT NOT NULL UNIQUE,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      student_id_fk INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      request_type TEXT NOT NULL CHECK (request_type IN ('equipment', 'consumable')),
      quantity REAL NOT NULL,
      returned_qty REAL NOT NULL DEFAULT 0,
      purpose TEXT NOT NULL DEFAULT '',
      is_group_request INTEGER NOT NULL DEFAULT 0,
      group_section TEXT DEFAULT '',
      group_subject TEXT DEFAULT '',
      session_id INTEGER REFERENCES lab_sessions(id) ON DELETE SET NULL,
      session_label TEXT DEFAULT '',
      window_start TEXT,
      window_end TEXT,
      pickup_opens_at TEXT,
      scheduled_pickup TEXT,
      return_deadline_at TEXT,
      pickup_expires_at TEXT,
      status TEXT NOT NULL DEFAULT 'Pending',
      student_id_verified INTEGER NOT NULL DEFAULT 0,
      handled_by INTEGER REFERENCES users(id),
      handled_by_name TEXT DEFAULT '',
      handled_at TEXT,
      rejection_reason TEXT DEFAULT '',
      release_notes TEXT DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS return_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL REFERENCES borrow_requests(id) ON DELETE CASCADE,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      student_id_fk INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      qty_returned REAL NOT NULL,
      condition_on_return TEXT NOT NULL,
      is_partial INTEGER NOT NULL DEFAULT 0,
      remarks TEXT DEFAULT '',
      processed_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS breakage_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_code TEXT NOT NULL UNIQUE,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      request_id INTEGER REFERENCES borrow_requests(id) ON DELETE SET NULL,
      student_id_fk INTEGER REFERENCES users(id) ON DELETE SET NULL,
      quantity REAL NOT NULL DEFAULT 1,
      condition TEXT NOT NULL,
      incident_date TEXT NOT NULL DEFAULT (datetime('now')),
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Open',
      recorded_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS repair_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      repair_code TEXT NOT NULL UNIQUE,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      breakage_id INTEGER REFERENCES breakage_records(id) ON DELETE SET NULL,
      quantity REAL NOT NULL DEFAULT 1,
      issue_description TEXT NOT NULL,
      vendor_or_technician TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'In Progress',
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT,
      resolution_notes TEXT DEFAULT '',
      recorded_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS student_warnings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id_fk INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      lab_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      request_id INTEGER REFERENCES borrow_requests(id) ON DELETE SET NULL,
      warning_type TEXT NOT NULL DEFAULT 'Overdue',
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active',
      issued_by INTEGER REFERENCES users(id),
      cleared_by INTEGER REFERENCES users(id),
      clear_reason TEXT DEFAULT '',
      cleared_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'system',
      link TEXT DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lab_id INTEGER REFERENCES laboratories(id) ON DELETE SET NULL,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      details TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  ensureColumn('laboratories', 'department', "TEXT NOT NULL DEFAULT 'College of Arts and Sciences (CAS)'");
  ensureColumn('laboratories', 'operating_open', "TEXT NOT NULL DEFAULT '07:00'");
  ensureColumn('laboratories', 'operating_close', "TEXT NOT NULL DEFAULT '21:00'");
  ensureColumn('laboratories', 'return_buffer_minutes', 'INTEGER NOT NULL DEFAULT 15');
  ensureColumn('laboratories', 'pickup_window_before_minutes', 'INTEGER NOT NULL DEFAULT 15');
  ensureColumn('inventory_items', 'max_qty_override', 'REAL');
  ensureColumn('borrow_requests', 'session_id', 'INTEGER REFERENCES lab_sessions(id) ON DELETE SET NULL');
  ensureColumn('borrow_requests', 'session_label', "TEXT DEFAULT ''");
  ensureColumn('borrow_requests', 'window_start', 'TEXT');
  ensureColumn('borrow_requests', 'window_end', 'TEXT');
  ensureColumn('borrow_requests', 'pickup_opens_at', 'TEXT');

  sqliteDb.exec(`CREATE INDEX IF NOT EXISTS idx_requests_window ON borrow_requests(item_id, status, window_start, window_end);`);
}

let readyPromise = null;

function initSchema() {
  if (!readyPromise) {
    readyPromise = (async () => {
      if (isPostgres) {
        await initPostgresSchema();
      } else {
        initSqliteSchema();
      }
    })().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = {
  db,
  dbPath,
  uploadsDir,
  isPostgres,
  runTransaction,
  initSchema,
  asyncHandler,
};
