const jwt = require('jsonwebtoken');
const { db } = require('../db');
const { getInstructorMembership } = require('../utils/helpers');

const JWT_SECRET = process.env.JWT_SECRET || 'chmsu-lab-inventory-secret-key-2026';
const SESSION_EXPIRY = process.env.SESSION_EXPIRY || '2h';

function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      email: user.email,
    },
    JWT_SECRET,
    { expiresIn: SESSION_EXPIRY }
  );
}

async function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = await db.get(
      `SELECT id, role, full_name, email, student_id, employee_id, program_section, department,
              is_verified, created_at
       FROM users WHERE id = ?`,
      payload.sub
    );

    if (!user) {
      return res.status(401).json({ error: 'Account no longer exists.' });
    }
    if (!user.is_verified) {
      return res.status(403).json({ error: 'Email verification required before accessing the system.' });
    }
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Session expired or invalid token. Please log in again.' });
  }
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user || req.user.role !== role) {
      return res.status(403).json({ error: `Access denied. ${role} account required.` });
    }
    next();
  };
}

function requireLabAccess(paramName = 'labId') {
  return async (req, res, next) => {
    try {
      if (!req.user || req.user.role !== 'instructor') {
        return res.status(403).json({ error: 'Instructor access required.' });
      }
      const labId = Number(req.params[paramName] || req.body.lab_id || req.query.lab_id);
      if (!labId) {
        return res.status(400).json({ error: 'Valid laboratory ID is required.' });
      }
      const membership = await getInstructorMembership(req.user.id, labId);
      if (!membership) {
        return res.status(403).json({ error: 'Access denied: You can only manage laboratories under your College / Department.' });
      }
      req.labMembership = membership;
      req.labId = labId;
      next();
    } catch (err) {
      next(err);
    }
  };
}

function requirePrimaryLab(paramName = 'labId') {
  return requireLabAccess(paramName);
}

module.exports = {
  JWT_SECRET,
  SESSION_EXPIRY,
  signToken,
  authenticate,
  requireRole,
  requireLabAccess,
  requirePrimaryLab,
};
