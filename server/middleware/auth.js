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

function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db
      .prepare(
        `SELECT id, role, full_name, email, student_id, employee_id, program_section, department,
                is_verified, warning_count, eligibility_status, restricted_until, created_at
         FROM users WHERE id = ?`
      )
      .get(payload.sub);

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
  return (req, res, next) => {
    if (!req.user || req.user.role !== 'instructor') {
      return res.status(403).json({ error: 'Instructor access required.' });
    }
    const labId = Number(req.params[paramName] || req.body.lab_id || req.query.lab_id);
    if (!labId) {
      return res.status(400).json({ error: 'Valid laboratory ID is required.' });
    }
    const membership = getInstructorMembership(req.user.id, labId);
    if (!membership) {
      return res.status(403).json({ error: 'You are not an active Lab In-charge for this laboratory.' });
    }
    req.labMembership = membership;
    req.labId = labId;
    next();
  };
}

function requirePrimaryLab(paramName = 'labId') {
  return (req, res, next) => {
    if (!req.user || req.user.role !== 'instructor') {
      return res.status(403).json({ error: 'Instructor access required.' });
    }
    const labId = Number(req.params[paramName] || req.body.lab_id);
    const membership = getInstructorMembership(req.user.id, labId);
    if (!membership || membership.role !== 'primary') {
      return res.status(403).json({ error: 'Only the Primary In-charge of this laboratory can perform this action.' });
    }
    req.labMembership = membership;
    req.labId = labId;
    next();
  };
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
