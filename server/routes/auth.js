const express = require('express');
const { db } = require('../db');
const { hashPassword, verifyPassword, generateOtp, hashOtp } = require('../utils/crypto');
const { authenticate, signToken } = require('../middleware/auth');
const { logAudit, createNotification, getStudentCollegeFromProgram, instructorCanAccessLab } = require('../utils/helpers');
const { sendOtpEmail } = require('../utils/mailer');

const router = express.Router();

const GENERAL_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;
const CHMSU_EMAIL_REGEX = /^[^\s@]+@chmsu\.edu\.ph$/i;
const STUDENT_ID_REGEX = /^\d{8}$/;

function storeOtp(email, purpose, code) {
  const codeHash = hashOtp(code);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  db.prepare(`UPDATE otp_codes SET used = 1 WHERE email = ? AND purpose = ? AND used = 0`).run(
    email.toLowerCase(),
    purpose
  );

  db.prepare(
    `INSERT INTO otp_codes (email, purpose, code_hash, expires_at)
     VALUES (?, ?, ?, ?)`
  ).run(email.toLowerCase(), purpose, codeHash, expiresAt);

  return { expiresAt };
}

function sanitizeUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    role: u.role,
    full_name: u.full_name,
    email: u.email,
    student_id: u.student_id,
    employee_id: u.employee_id,
    program_section: u.program_section,
    department: u.department,
    is_verified: Boolean(u.is_verified),
    warning_count: u.warning_count,
    eligibility_status: u.eligibility_status,
    restricted_until: u.restricted_until,
    created_at: u.created_at,
  };
}

router.post('/register', async (req, res) => {
  try {
    const {
      role,
      full_name,
      email,
      password,
      student_id,
      employee_id,
      program_section,
      department,
    } = req.body;

    if (!['student', 'instructor'].includes(role)) {
      return res.status(400).json({ error: 'Invalid role. Only Student and Instructor accounts are supported.' });
    }
    if (!full_name || full_name.trim().length < 2) {
      return res.status(400).json({ error: 'Full name is required.' });
    }
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!GENERAL_EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (role === 'instructor' && !CHMSU_EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({
        error: 'Instructors (Lab In-charge) must register with a valid CHMSU institutional email (@chmsu.edu.ph).',
      });
    }
    if (!password || String(password).length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }

    let cleanStudentId = null;
    let cleanEmployeeId = null;

    if (role === 'student') {
      cleanStudentId = String(student_id || '').trim();
      if (!STUDENT_ID_REGEX.test(cleanStudentId)) {
        return res.status(400).json({ error: 'Student ID must be an 8-digit number (e.g., 20240321).' });
      }
      if (!program_section || !program_section.trim()) {
        return res.status(400).json({ error: 'Program & Section is required for students.' });
      }
    } else {
      cleanEmployeeId = String(employee_id || '').trim().toUpperCase();
      if (!cleanEmployeeId || cleanEmployeeId.length < 4) {
        return res.status(400).json({ error: 'Valid CHMSU Employee ID is required (e.g., EMP-2024-001).' });
      }
      if (STUDENT_ID_REGEX.test(cleanEmployeeId)) {
        return res.status(400).json({
          error: 'Students cannot register as Instructors. Please enter a valid CHMSU Employee ID.',
        });
      }
      if (!department || !department.trim()) {
        return res.status(400).json({ error: 'College / Department is required for instructors.' });
      }
    }

    const existingEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existingEmail) {
      return res.status(409).json({ error: 'An account with this email address is already registered.' });
    }
    if (cleanStudentId && db.prepare('SELECT id FROM users WHERE student_id = ?').get(cleanStudentId)) {
      return res.status(409).json({ error: 'This Student ID is already registered.' });
    }
    if (cleanEmployeeId && db.prepare('SELECT id FROM users WHERE employee_id = ?').get(cleanEmployeeId)) {
      return res.status(409).json({ error: 'This Employee ID is already registered.' });
    }

    // Generate & send REAL OTP email BEFORE saving the account (aborts if email is not real / undeliverable!)
    const code = generateOtp();
    await sendOtpEmail({
      to: cleanEmail,
      code,
      purpose: 'verify_email',
      fullName: full_name.trim(),
    });

    const studentDepartment = role === 'student' ? getStudentCollegeFromProgram(program_section) : department.trim();

    const passwordHash = hashPassword(password);
    const info = db
      .prepare(
        `INSERT INTO users (role, full_name, email, student_id, employee_id, program_section, department, password_hash, is_verified)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
      )
      .run(
        role,
        full_name.trim(),
        cleanEmail,
        cleanStudentId,
        cleanEmployeeId,
        role === 'student' ? program_section.trim() : null,
        studentDepartment,
        passwordHash
      );

    const { expiresAt } = storeOtp(cleanEmail, 'verify_email', code);

    logAudit({
      user: { id: info.lastInsertRowid, full_name: full_name.trim(), role },
      action: 'REGISTER_ACCOUNT',
      entityType: 'user',
      entityId: cleanStudentId || cleanEmployeeId,
      details: `${role} registered with ${cleanEmail}; real OTP email dispatched.`,
    });

    return res.status(201).json({
      message: `A 6-digit verification OTP was sent to ${cleanEmail}. Please check your Inbox (or Spam folder) to verify your account.`,
      email: cleanEmail,
      requires_verification: true,
      otp_expires_at: expiresAt,
    });
  } catch (err) {
    console.error('Register error:', err.message);
    return res.status(err.statusCode || 500).json({ error: err.message || 'Registration failed.' });
  }
});

router.post('/verify-otp', (req, res) => {
  try {
    const cleanEmail = String(req.body.email || '').trim().toLowerCase();
    const code = String(req.body.code || '').trim();

    if (!cleanEmail || !code) {
      return res.status(400).json({ error: 'Email and 6-digit OTP code are required.' });
    }

    const otpRow = db
      .prepare(
        `SELECT * FROM otp_codes
         WHERE email = ? AND purpose = 'verify_email' AND used = 0
         ORDER BY id DESC LIMIT 1`
      )
      .get(cleanEmail);

    if (!otpRow) {
      return res.status(400).json({ error: 'No active verification code found. Please request a new OTP.' });
    }
    if (new Date(otpRow.expires_at) < new Date()) {
      return res.status(400).json({ error: 'Verification OTP has expired. Please request a new code.' });
    }
    if (otpRow.code_hash !== hashOtp(code)) {
      return res.status(400).json({ error: 'Incorrect OTP code. Please check your email and try again.' });
    }

    db.prepare(`UPDATE otp_codes SET used = 1 WHERE id = ?`).run(otpRow.id);
    db.prepare(`UPDATE users SET is_verified = 1, updated_at = datetime('now') WHERE email = ?`).run(cleanEmail);

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
    const token = signToken(user);

    createNotification({
      userId: user.id,
      title: 'Welcome to CHMSU Lab Inventory System',
      message:
        user.role === 'student'
          ? 'Your student account is verified. Present your CHMSU Student ID to the Lab In-charge when picking up approved items.'
          : `Your instructor account is verified. You now have immediate access to all laboratories under ${user.department}.`,
      category: 'system',
    });

    logAudit({
      user,
      action: 'VERIFY_EMAIL_OTP',
      entityType: 'user',
      entityId: user.student_id || user.employee_id,
      details: 'Email OTP verified successfully.',
    });

    return res.json({
      message: 'Email verified successfully! Signing you in.',
      token,
      user: sanitizeUser(user),
      session_timeout_minutes: 30,
    });
  } catch (err) {
    console.error('Verify OTP error:', err);
    return res.status(500).json({ error: 'OTP verification failed.' });
  }
});

router.post('/resend-otp', async (req, res) => {
  try {
    const cleanEmail = String(req.body.email || '').trim().toLowerCase();
    const purpose = req.body.purpose === 'reset_password' ? 'reset_password' : 'verify_email';

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
    if (!user) {
      return res.status(404).json({ error: 'No account found for that CHMSU email.' });
    }

    const code = generateOtp();
    await sendOtpEmail({ to: cleanEmail, code, purpose, fullName: user.full_name });
    const { expiresAt } = storeOtp(cleanEmail, purpose, code);

    return res.json({
      message: `A new 6-digit OTP has been sent to ${cleanEmail}. Please check your inbox.`,
      otp_expires_at: expiresAt,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message || 'Could not resend OTP.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const identifier = String(req.body.identifier || req.body.email || '').trim();
    const password = String(req.body.password || '');

    if (!identifier || !password) {
      return res.status(400).json({ error: 'Email or ID number and password are required.' });
    }

    const user = db
      .prepare(
        `SELECT * FROM users
         WHERE lower(email) = lower(?) OR student_id = ? OR upper(employee_id) = upper(?)`
      )
      .get(identifier, identifier, identifier);

    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid credentials. Please check your email/ID and password.' });
    }

    if (!user.is_verified) {
      const code = generateOtp();
      await sendOtpEmail({ to: user.email, code, purpose: 'verify_email', fullName: user.full_name });
      storeOtp(user.email, 'verify_email', code);

      return res.status(403).json({
        error: `Your CHMSU email is not yet verified. A fresh 6-digit OTP was sent to ${user.email}.`,
        requires_verification: true,
        email: user.email,
      });
    }

    const token = signToken(user);

    logAudit({
      user,
      action: 'LOGIN',
      entityType: 'session',
      entityId: user.student_id || user.employee_id,
      details: `${user.role} logged in.`,
    });

    return res.json({
      token,
      user: sanitizeUser(user),
      session_timeout_minutes: 30,
    });
  } catch (err) {
    console.error('Login error:', err.message);
    return res.status(err.statusCode || 500).json({ error: err.message || 'Login failed.' });
  }
});

router.post('/forgot-password', async (req, res) => {
  try {
    const cleanEmail = String(req.body.email || '').trim().toLowerCase();
    if (!cleanEmail) {
      return res.status(400).json({ error: 'Please enter your CHMSU email.' });
    }

    const user = db.prepare('SELECT id, full_name, email FROM users WHERE email = ?').get(cleanEmail);
    if (!user) {
      return res.status(404).json({ error: 'No registered account found with that CHMSU email.' });
    }

    const code = generateOtp();
    await sendOtpEmail({ to: cleanEmail, code, purpose: 'reset_password', fullName: user.full_name });
    const { expiresAt } = storeOtp(cleanEmail, 'reset_password', code);

    return res.json({
      message: `A 6-digit password reset OTP has been sent to ${cleanEmail}. Check your inbox.`,
      email: cleanEmail,
      otp_expires_at: expiresAt,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message || 'Could not start password reset.' });
  }
});

router.post('/reset-password', (req, res) => {
  try {
    const cleanEmail = String(req.body.email || '').trim().toLowerCase();
    const code = String(req.body.code || '').trim();
    const newPassword = String(req.body.new_password || '');

    if (!cleanEmail || !code || newPassword.length < 8) {
      return res.status(400).json({
        error: 'Email, 6-digit OTP, and a new password (at least 8 characters) are required.',
      });
    }

    const otpRow = db
      .prepare(
        `SELECT * FROM otp_codes
         WHERE email = ? AND purpose = 'reset_password' AND used = 0
         ORDER BY id DESC LIMIT 1`
      )
      .get(cleanEmail);

    if (!otpRow || new Date(otpRow.expires_at) < new Date() || otpRow.code_hash !== hashOtp(code)) {
      return res.status(400).json({ error: 'Invalid or expired reset OTP code.' });
    }

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
    if (!user) return res.status(404).json({ error: 'Account not found.' });

    db.prepare(`UPDATE otp_codes SET used = 1 WHERE id = ?`).run(otpRow.id);
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      hashPassword(newPassword),
      user.id
    );

    logAudit({
      user,
      action: 'RESET_PASSWORD',
      entityType: 'user',
      entityId: user.student_id || user.employee_id,
      details: 'Password reset via email OTP.',
    });

    return res.json({ message: 'Password has been reset successfully. You can now log in.' });
  } catch (err) {
    return res.status(500).json({ error: 'Password reset failed.' });
  }
});

router.get('/me', authenticate, (req, res) => {
  let assignedLabs = [];
  if (req.user.role === 'instructor') {
    assignedLabs = db
      .prepare(
        `SELECT id, name, code, building, room, lab_type, department
         FROM laboratories
         ORDER BY name ASC`
      )
      .all()
      .filter((lab) => instructorCanAccessLab(req.user, lab));
  }

  const sanitized = sanitizeUser(req.user);
  if (sanitized.role === 'student' && !sanitized.department) {
    sanitized.department = getStudentCollegeFromProgram(sanitized.program_section);
  }

  return res.json({
    user: sanitized,
    assigned_labs: assignedLabs,
  });
});

router.put('/profile', authenticate, (req, res) => {
  const { full_name, program_section, department } = req.body;
  if (!full_name || full_name.trim().length < 2) {
    return res.status(400).json({ error: 'Full name is required.' });
  }

  const nextDepartment =
    req.user.role === 'student'
      ? getStudentCollegeFromProgram(program_section || req.user.program_section)
      : department
      ? department.trim()
      : null;

  db.prepare(
    `UPDATE users
     SET full_name = ?,
         program_section = COALESCE(?, program_section),
         department = COALESCE(?, department),
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    full_name.trim(),
    req.user.role === 'student' && program_section ? program_section.trim() : null,
    nextDepartment,
    req.user.id
  );

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  logAudit({
    user: updated,
    action: 'UPDATE_PROFILE',
    entityType: 'user',
    entityId: updated.student_id || updated.employee_id,
    details: 'Updated profile details.',
  });

  return res.json({ message: 'Profile updated.', user: sanitizeUser(updated) });
});

router.put('/change-password', authenticate, (req, res) => {
  const { current_password, new_password } = req.body;
  if (!current_password || !new_password || String(new_password).length < 8) {
    return res.status(400).json({ error: 'Current password and a new password (min 8 chars) are required.' });
  }

  const fullUser = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!verifyPassword(current_password, fullUser.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }

  db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
    hashPassword(new_password),
    req.user.id
  );

  logAudit({
    user: req.user,
    action: 'CHANGE_PASSWORD',
    entityType: 'user',
    entityId: req.user.student_id || req.user.employee_id,
    details: 'Password changed from profile settings.',
  });

  return res.json({ message: 'Password updated successfully.' });
});

module.exports = router;
