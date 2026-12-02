const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { db, asyncHandler } = require('../db');
const { hashPassword, verifyPassword, generateOtp, hashOtp } = require('../utils/crypto');
const { authenticate, signToken, JWT_SECRET } = require('../middleware/auth');
const { logAudit, createNotification, getStudentCollegeFromProgram, instructorCanAccessLab } = require('../utils/helpers');
const { sendOtpEmail } = require('../utils/mailer');

const router = express.Router();

const GENERAL_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;
const CHMSU_EMAIL_REGEX = /^[^\s@]+@chmsu\.edu\.ph$/i;
const STUDENT_ID_REGEX = /^\d{8}$/;

function getGoogleClientId() {
  return String(process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '').trim();
}

async function verifyGoogleIdToken(credential, expectedClientId) {
  const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`;
  const res = await fetch(url);
  if (!res.ok) {
    const err = new Error('Google sign-in token could not be verified. Please try signing in with Google again.');
    err.statusCode = 401;
    throw err;
  }
  const payload = await res.json();
  const validIssuers = ['accounts.google.com', 'https://accounts.google.com'];
  if (!validIssuers.includes(payload.iss)) {
    const err = new Error('Invalid Google token issuer.');
    err.statusCode = 401;
    throw err;
  }
  if (payload.aud !== expectedClientId) {
    const err = new Error('Google sign-in token audience mismatch. Please check GOOGLE_CLIENT_ID configuration.');
    err.statusCode = 401;
    throw err;
  }
  if (!(payload.email_verified === true || payload.email_verified === 'true')) {
    const err = new Error('Your Google account email is not verified.');
    err.statusCode = 403;
    throw err;
  }
  if (payload.exp && Number(payload.exp) * 1000 <= Date.now()) {
    const err = new Error('Google sign-in session expired. Please try again.');
    err.statusCode = 401;
    throw err;
  }
  return {
    email: String(payload.email || '').trim().toLowerCase(),
    full_name: String(payload.name || payload.given_name || '').trim(),
    picture: payload.picture || null,
  };
}

// Public auth provider configuration (tells frontend whether Google OAuth & Gmail OTP are active)
router.get('/config', (_req, res) => {
  const googleClientId = getGoogleClientId();
  return res.json({
    google_enabled: Boolean(googleClientId),
    google_client_id: googleClientId || null,
    email_otp_login_enabled: Boolean(process.env.SMTP_USER && process.env.SMTP_PASS),
  });
});

async function storeOtp(email, purpose, code) {
  const codeHash = hashOtp(code);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  await db.run(
    `UPDATE otp_codes SET used = 1 WHERE lower(email) = lower(?) AND purpose = ? AND used = 0`,
    email.toLowerCase(),
    purpose
  );

  await db.run(
    `INSERT INTO otp_codes (email, purpose, code_hash, expires_at)
     VALUES (?, ?, ?, ?)`,
    email.toLowerCase(),
    purpose,
    codeHash,
    expiresAt
  );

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
    created_at: u.created_at,
  };
}

router.post('/register', asyncHandler(async (req, res) => {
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

    const existingEmail = await db.get('SELECT id FROM users WHERE lower(email) = lower(?)', cleanEmail);
    if (existingEmail) {
      return res.status(409).json({ error: 'An account with this email address is already registered.' });
    }
    if (cleanStudentId && (await db.get('SELECT id FROM users WHERE student_id = ?', cleanStudentId))) {
      return res.status(409).json({ error: 'This Student ID is already registered.' });
    }
    if (cleanEmployeeId && (await db.get('SELECT id FROM users WHERE upper(employee_id) = upper(?)', cleanEmployeeId))) {
      return res.status(409).json({ error: 'This Employee ID is already registered.' });
    }

    const code = generateOtp();
    await sendOtpEmail({
      to: cleanEmail,
      code,
      purpose: 'verify_email',
      fullName: full_name.trim(),
    });

    const userDepartment = role === 'student' ? getStudentCollegeFromProgram(program_section) : department.trim();

    const passwordHash = hashPassword(password);
    const info = await db.run(
      `INSERT INTO users (role, full_name, email, student_id, employee_id, program_section, department, password_hash, is_verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      role,
      full_name.trim(),
      cleanEmail,
      cleanStudentId,
      cleanEmployeeId,
      role === 'student' ? program_section.trim() : null,
      userDepartment,
      passwordHash
    );

    const { expiresAt } = await storeOtp(cleanEmail, 'verify_email', code);

    await logAudit({
      user: { id: Number(info.lastInsertRowid), full_name: full_name.trim(), role },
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
}));

router.post('/verify-otp', asyncHandler(async (req, res) => {
  const cleanEmail = String(req.body.email || '').trim().toLowerCase();
  const code = String(req.body.code || '').trim();

  if (!cleanEmail || !code) {
    return res.status(400).json({ error: 'Email and 6-digit OTP code are required.' });
  }

  const otpRow = await db.get(
    `SELECT * FROM otp_codes
     WHERE lower(email) = lower(?) AND purpose = 'verify_email' AND used = 0
     ORDER BY id DESC LIMIT 1`,
    cleanEmail
  );

  if (!otpRow) {
    return res.status(400).json({ error: 'No active verification code found. Please request a new OTP.' });
  }
  if (new Date(otpRow.expires_at) < new Date()) {
    return res.status(400).json({ error: 'Verification OTP has expired. Please request a new code.' });
  }
  if (otpRow.code_hash !== hashOtp(code)) {
    return res.status(400).json({ error: 'Incorrect OTP code. Please check your email and try again.' });
  }

  await db.run(`UPDATE otp_codes SET used = 1 WHERE id = ?`, otpRow.id);
  await db.run(`UPDATE users SET is_verified = 1, updated_at = datetime('now') WHERE lower(email) = lower(?)`, cleanEmail);

  const user = await db.get('SELECT * FROM users WHERE lower(email) = lower(?)', cleanEmail);
  const token = signToken(user);

  await createNotification({
    userId: user.id,
    title: 'Welcome to CHMSU Lab Inventory System',
    message:
      user.role === 'student'
        ? 'Your student account is verified. Present your CHMSU Student ID to the Lab In-charge when picking up approved items.'
        : `Your instructor account is verified. You now have immediate access to all laboratories under ${user.department}.`,
    category: 'system',
  });

  await logAudit({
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
}));

router.post('/resend-otp', asyncHandler(async (req, res) => {
  try {
    const cleanEmail = String(req.body.email || '').trim().toLowerCase();
    const purpose = ['reset_password', 'login_otp', 'verify_email'].includes(req.body.purpose)
      ? req.body.purpose
      : 'verify_email';

    const user = await db.get('SELECT * FROM users WHERE lower(email) = lower(?)', cleanEmail);
    if (!user) {
      return res.status(404).json({ error: 'No account found for that email address.' });
    }

    const code = generateOtp();
    await sendOtpEmail({ to: cleanEmail, code, purpose, fullName: user.full_name });
    const { expiresAt } = await storeOtp(cleanEmail, purpose, code);

    return res.json({
      message: `A new 6-digit OTP has been sent to ${cleanEmail}. Please check your inbox.`,
      otp_expires_at: expiresAt,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message || 'Could not resend OTP.' });
  }
}));

router.post('/login', asyncHandler(async (req, res) => {
  try {
    const identifier = String(req.body.identifier || req.body.email || '').trim();
    const password = String(req.body.password || '');

    if (!identifier || !password) {
      return res.status(400).json({ error: 'Email or ID number and password are required.' });
    }

    const user = await db.get(
      `SELECT * FROM users
       WHERE lower(email) = lower(?) OR student_id = ? OR upper(employee_id) = upper(?)`,
      identifier,
      identifier,
      identifier
    );

    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid credentials. Please check your email/ID and password.' });
    }

    if (!user.is_verified) {
      const code = generateOtp();
      await sendOtpEmail({ to: user.email, code, purpose: 'verify_email', fullName: user.full_name });
      await storeOtp(user.email, 'verify_email', code);

      return res.status(403).json({
        error: `Your email is not yet verified. A fresh 6-digit OTP was sent to ${user.email}.`,
        requires_verification: true,
        email: user.email,
      });
    }

    const token = signToken(user);

    await logAudit({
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
}));

// Passwordless Sign-In with Gmail / Email 6-Digit Code (Step 1: Send Code)
router.post('/email-login/request', asyncHandler(async (req, res) => {
  try {
    const cleanEmail = String(req.body.email || '').trim().toLowerCase();
    if (!GENERAL_EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid Gmail or CHMSU email address.' });
    }

    const user = await db.get('SELECT * FROM users WHERE lower(email) = lower(?)', cleanEmail);
    if (!user) {
      return res.status(404).json({
        error: 'No registered account found for that email. Please switch to the Register tab to create your account first.',
      });
    }

    const code = generateOtp();
    await sendOtpEmail({
      to: user.email,
      code,
      purpose: 'login_otp',
      fullName: user.full_name,
    });
    const { expiresAt } = await storeOtp(user.email, 'login_otp', code);

    return res.json({
      message: `A 6-digit sign-in code was sent to ${user.email}. Check your Gmail inbox (or Spam folder) and enter it below.`,
      email: user.email,
      otp_expires_at: expiresAt,
    });
  } catch (err) {
    console.error('Email login request error:', err.message);
    return res.status(err.statusCode || 500).json({ error: err.message || 'Could not send Gmail sign-in code.' });
  }
}));

// Passwordless Sign-In with Gmail / Email 6-Digit Code (Step 2: Verify Code & Sign In)
router.post('/email-login/verify', asyncHandler(async (req, res) => {
  const cleanEmail = String(req.body.email || '').trim().toLowerCase();
  const code = String(req.body.code || '').trim();

  if (!cleanEmail || !code) {
    return res.status(400).json({ error: 'Email and 6-digit sign-in code are required.' });
  }

  const otpRow = await db.get(
    `SELECT * FROM otp_codes
     WHERE lower(email) = lower(?) AND purpose = 'login_otp' AND used = 0
     ORDER BY id DESC LIMIT 1`,
    cleanEmail
  );

  if (!otpRow) {
    return res.status(400).json({ error: 'No active sign-in code found. Please request a new code.' });
  }
  if (new Date(otpRow.expires_at) < new Date()) {
    return res.status(400).json({ error: 'Sign-in code has expired. Please request a new one.' });
  }
  if (otpRow.code_hash !== hashOtp(code)) {
    return res.status(400).json({ error: 'Incorrect 6-digit sign-in code. Please check your inbox and try again.' });
  }

  const user = await db.get('SELECT * FROM users WHERE lower(email) = lower(?)', cleanEmail);
  if (!user) {
    return res.status(404).json({ error: 'Account not found.' });
  }

  await db.run('UPDATE otp_codes SET used = 1 WHERE id = ?', otpRow.id);
  if (!user.is_verified) {
    await db.run(`UPDATE users SET is_verified = 1, updated_at = datetime('now') WHERE id = ?`, user.id);
    user.is_verified = 1;
  }

  const token = signToken(user);

  await logAudit({
    user,
    action: 'LOGIN_EMAIL_OTP',
    entityType: 'session',
    entityId: user.student_id || user.employee_id,
    details: `${user.role} signed in via Gmail / Email 6-digit code.`,
  });

  return res.json({
    message: 'Signed in successfully with your email code.',
    token,
    user: sanitizeUser(user),
    session_timeout_minutes: 30,
  });
}));

// Official Google / Gmail Sign-In (Google Identity Services ID Token verification)
router.post('/google', asyncHandler(async (req, res) => {
  try {
    const googleClientId = getGoogleClientId();
    if (!googleClientId) {
      return res.status(503).json({
        error:
          'Google Account Picker is not configured yet (GOOGLE_CLIENT_ID missing). You can sign in right now using "Sign in with Gmail Code" below!',
      });
    }

    const credential = String(req.body.credential || '').trim();
    if (!credential) {
      return res.status(400).json({ error: 'Google sign-in credential is required.' });
    }

    const profile = await verifyGoogleIdToken(credential, googleClientId);
    if (!profile.email) {
      return res.status(400).json({ error: 'Google did not provide an email address for this account.' });
    }

    const existing = await db.get('SELECT * FROM users WHERE lower(email) = lower(?)', profile.email);
    if (existing) {
      if (!existing.is_verified) {
        await db.run(`UPDATE users SET is_verified = 1, updated_at = datetime('now') WHERE id = ?`, existing.id);
        existing.is_verified = 1;
      }

      const token = signToken(existing);
      await logAudit({
        user: existing,
        action: 'LOGIN_GOOGLE',
        entityType: 'session',
        entityId: existing.student_id || existing.employee_id,
        details: `${existing.role} signed in via Google (${profile.email}).`,
      });

      return res.json({
        token,
        user: sanitizeUser(existing),
        session_timeout_minutes: 30,
      });
    }

    // New Google/Gmail account: issue short-lived onboarding token so user completes CHMSU profile without OTP/password
    const onboardingToken = jwt.sign(
      {
        purpose: 'google_onboarding',
        email: profile.email,
        full_name: profile.full_name,
      },
      JWT_SECRET,
      { expiresIn: '15m' }
    );

    return res.json({
      needs_profile: true,
      onboarding_token: onboardingToken,
      profile: {
        email: profile.email,
        full_name: profile.full_name,
        picture: profile.picture,
        is_chmsu_email: CHMSU_EMAIL_REGEX.test(profile.email),
      },
      message: `Google account (${profile.email}) verified! Complete your CHMSU profile below to finish signing in.`,
    });
  } catch (err) {
    console.error('Google sign-in error:', err.message);
    return res.status(err.statusCode || 500).json({ error: err.message || 'Google sign-in failed.' });
  }
}));

// Complete first-time CHMSU profile for a newly Google-authenticated account
router.post('/google/complete', asyncHandler(async (req, res) => {
  try {
    const {
      onboarding_token,
      role,
      full_name,
      student_id,
      employee_id,
      program_section,
      department,
    } = req.body;

    if (!onboarding_token) {
      return res.status(400).json({ error: 'Google verification session expired. Please click Continue with Google again.' });
    }

    let payload;
    try {
      payload = jwt.verify(String(onboarding_token), JWT_SECRET);
    } catch (_) {
      return res.status(401).json({ error: 'Google verification session expired. Please click Continue with Google again.' });
    }

    if (payload.purpose !== 'google_onboarding' || !payload.email) {
      return res.status(400).json({ error: 'Invalid Google onboarding token.' });
    }

    const cleanEmail = String(payload.email).trim().toLowerCase();
    const cleanName = String(full_name || payload.full_name || '').trim();

    if (!['student', 'instructor'].includes(role)) {
      return res.status(400).json({ error: 'Please choose Student or Instructor account type.' });
    }
    if (cleanName.length < 2) {
      return res.status(400).json({ error: 'Full name is required.' });
    }
    if (role === 'instructor' && !CHMSU_EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({
        error: 'Instructors (Lab In-charge) must sign in with a CHMSU Google Workspace email (@chmsu.edu.ph).',
      });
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

    const existingEmail = await db.get('SELECT id FROM users WHERE lower(email) = lower(?)', cleanEmail);
    if (existingEmail) {
      return res.status(409).json({ error: 'This email is already registered. Please click Continue with Google to sign in.' });
    }
    if (cleanStudentId && (await db.get('SELECT id FROM users WHERE student_id = ?', cleanStudentId))) {
      return res.status(409).json({ error: 'This Student ID is already registered.' });
    }
    if (cleanEmployeeId && (await db.get('SELECT id FROM users WHERE upper(employee_id) = upper(?)', cleanEmployeeId))) {
      return res.status(409).json({ error: 'This Employee ID is already registered.' });
    }

    const userDepartment = role === 'student' ? getStudentCollegeFromProgram(program_section) : department.trim();
    const randomPasswordHash = hashPassword(crypto.randomBytes(32).toString('hex'));

    const info = await db.run(
      `INSERT INTO users (role, full_name, email, student_id, employee_id, program_section, department, password_hash, is_verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      role,
      cleanName,
      cleanEmail,
      cleanStudentId,
      cleanEmployeeId,
      role === 'student' ? program_section.trim() : null,
      userDepartment,
      randomPasswordHash
    );

    const newUser = await db.get('SELECT * FROM users WHERE id = ?', Number(info.lastInsertRowid));
    const token = signToken(newUser);

    await createNotification({
      userId: newUser.id,
      title: 'Welcome to CHMSU Lab Inventory System',
      message:
        newUser.role === 'student'
          ? 'Your student account is verified via Google. Present your CHMSU Student ID to the Lab In-charge when picking up approved items.'
          : `Your instructor account is verified via Google. You now have immediate access to all laboratories under ${newUser.department}.`,
      category: 'system',
    });

    await logAudit({
      user: newUser,
      action: 'REGISTER_GOOGLE',
      entityType: 'user',
      entityId: newUser.student_id || newUser.employee_id,
      details: `${role} created & verified account via Google Sign-In (${cleanEmail}).`,
    });

    return res.status(201).json({
      message: 'CHMSU profile completed! Signing you in.',
      token,
      user: sanitizeUser(newUser),
      session_timeout_minutes: 30,
    });
  } catch (err) {
    console.error('Google complete error:', err.message);
    return res.status(err.statusCode || 500).json({ error: err.message || 'Could not complete Google registration.' });
  }
}));

router.post('/forgot-password', asyncHandler(async (req, res) => {
  try {
    const cleanEmail = String(req.body.email || '').trim().toLowerCase();
    if (!cleanEmail) {
      return res.status(400).json({ error: 'Please enter your registered email.' });
    }

    const user = await db.get('SELECT id, full_name, email FROM users WHERE lower(email) = lower(?)', cleanEmail);
    if (!user) {
      return res.status(404).json({ error: 'No registered account found with that email.' });
    }

    const code = generateOtp();
    await sendOtpEmail({ to: cleanEmail, code, purpose: 'reset_password', fullName: user.full_name });
    const { expiresAt } = await storeOtp(cleanEmail, 'reset_password', code);

    return res.json({
      message: `A 6-digit password reset OTP has been sent to ${cleanEmail}. Check your inbox.`,
      email: cleanEmail,
      otp_expires_at: expiresAt,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message || 'Could not start password reset.' });
  }
}));

router.post('/reset-password', asyncHandler(async (req, res) => {
  const cleanEmail = String(req.body.email || '').trim().toLowerCase();
  const code = String(req.body.code || '').trim();
  const newPassword = String(req.body.new_password || '');

  if (!cleanEmail || !code || newPassword.length < 8) {
    return res.status(400).json({
      error: 'Email, 6-digit OTP, and a new password (at least 8 characters) are required.',
    });
  }

  const otpRow = await db.get(
    `SELECT * FROM otp_codes
     WHERE lower(email) = lower(?) AND purpose = 'reset_password' AND used = 0
     ORDER BY id DESC LIMIT 1`,
    cleanEmail
  );

  if (!otpRow || new Date(otpRow.expires_at) < new Date() || otpRow.code_hash !== hashOtp(code)) {
    return res.status(400).json({ error: 'Invalid or expired reset OTP code.' });
  }

  const user = await db.get('SELECT * FROM users WHERE lower(email) = lower(?)', cleanEmail);
  if (!user) return res.status(404).json({ error: 'Account not found.' });

  await db.run(`UPDATE otp_codes SET used = 1 WHERE id = ?`, otpRow.id);
  await db.run(
    `UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`,
    hashPassword(newPassword),
    user.id
  );

  await logAudit({
    user,
    action: 'RESET_PASSWORD',
    entityType: 'user',
    entityId: user.student_id || user.employee_id,
    details: 'Password reset via email OTP.',
  });

  return res.json({ message: 'Password has been reset successfully. You can now log in.' });
}));

router.get('/me', authenticate, asyncHandler(async (req, res) => {
  let assignedLabs = [];
  if (req.user.role === 'instructor') {
    const allLabs = await db.all(
      `SELECT id, name, code, building, room, lab_type, department
       FROM laboratories
       ORDER BY name ASC`
    );
    assignedLabs = allLabs.filter((lab) => instructorCanAccessLab(req.user, lab));
  }

  const sanitized = sanitizeUser(req.user);
  if (sanitized.role === 'student' && !sanitized.department) {
    sanitized.department = getStudentCollegeFromProgram(sanitized.program_section);
  }

  return res.json({
    user: sanitized,
    assigned_labs: assignedLabs,
  });
}));

router.put('/profile', authenticate, asyncHandler(async (req, res) => {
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

  await db.run(
    `UPDATE users
     SET full_name = ?,
         program_section = COALESCE(?, program_section),
         department = COALESCE(?, department),
         updated_at = datetime('now')
     WHERE id = ?`,
    full_name.trim(),
    req.user.role === 'student' && program_section ? program_section.trim() : null,
    nextDepartment,
    req.user.id
  );

  const updated = await db.get('SELECT * FROM users WHERE id = ?', req.user.id);
  await logAudit({
    user: updated,
    action: 'UPDATE_PROFILE',
    entityType: 'user',
    entityId: updated.student_id || updated.employee_id,
    details: 'Updated profile details.',
  });

  return res.json({ message: 'Profile updated.', user: sanitizeUser(updated) });
}));

router.put('/change-password', authenticate, asyncHandler(async (req, res) => {
  const { current_password, new_password } = req.body;
  if (!current_password || !new_password || String(new_password).length < 8) {
    return res.status(400).json({ error: 'Current password and a new password (min 8 chars) are required.' });
  }

  const fullUser = await db.get('SELECT * FROM users WHERE id = ?', req.user.id);
  if (!verifyPassword(current_password, fullUser.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }

  await db.run(
    `UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`,
    hashPassword(new_password),
    req.user.id
  );

  await logAudit({
    user: req.user,
    action: 'CHANGE_PASSWORD',
    entityType: 'user',
    entityId: req.user.student_id || req.user.employee_id,
    details: 'Password changed from profile settings.',
  });

  return res.json({ message: 'Password updated successfully.' });
}));

module.exports = router;
