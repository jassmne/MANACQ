const dns = require('dns').promises;
const nodemailer = require('nodemailer');

function getTransporter() {
  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!user || !pass) {
    return null;
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
}

async function verifyEmailDomainHasMx(email) {
  const parts = String(email || '').split('@');
  if (parts.length !== 2 || !parts[1]) return false;
  try {
    const records = await dns.resolveMx(parts[1]);
    return Array.isArray(records) && records.length > 0;
  } catch (err) {
    // Only reject if DNS definitively reports the domain has no mail servers;
    // ignore local resolver ECONNREFUSED/ETIMEOUT so SMTP handles delivery directly.
    if (err && ['ENOTFOUND', 'ENODATA', 'NOTFOUND'].includes(err.code)) {
      return false;
    }
    return true;
  }
}

async function sendOtpEmail({ to, code, purpose, fullName = '' }) {
  // 1. Require real SMTP configuration — never fake or reveal OTP on screen
  const transporter = getTransporter();
  if (!transporter) {
    const err = new Error(
      'Real email OTP delivery is required, but SMTP mail credentials are not yet configured in server/.env (SMTP_USER & SMTP_PASS). Please configure SMTP so real OTP emails can be sent.'
    );
    err.statusCode = 503;
    throw err;
  }

  // 2. Validate domain can receive mail when DNS MX is reachable
  const hasMx = await verifyEmailDomainHasMx(to);
  if (!hasMx) {
    const err = new Error('The email domain cannot receive emails. Please enter a real, active email address.');
    err.statusCode = 400;
    throw err;
  }

  const from = process.env.SMTP_FROM || `"CHMSU Lab Inventory System" <${process.env.SMTP_USER}>`;
  const isReset = purpose === 'reset_password';
  const isLogin = purpose === 'login_otp';
  const subject = isReset
    ? 'CHMSU Lab System — Password Reset OTP Code'
    : isLogin
      ? 'CHMSU Lab System — One-Time Sign-In Code'
      : 'CHMSU Lab System — Verify Your Email Address';
  const heading = isReset
    ? 'Password Reset Verification'
    : isLogin
      ? 'Sign In with Your Gmail / Email Code'
      : 'Verify Your CHMSU Email';
  const actionPhrase = isReset
    ? 'reset your password'
    : isLogin
      ? 'sign in to your account without a password'
      : 'complete your account registration';

  const html = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 520px; margin: 0 auto; background: #f5f9ff; padding: 28px; border-radius: 16px;">
      <div style="background: #ffffff; border: 1px solid #dbeafe; border-radius: 14px; padding: 28px;">
        <div style="color: #0284c7; font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase;">
          Carlos Hilado Memorial State University
        </div>
        <h2 style="margin: 6px 0 12px; color: #0f172a; font-size: 20px;">
          ${heading}
        </h2>
        <p style="color: #475569; font-size: 14px; line-height: 1.6;">
          Hello${fullName ? ' ' + fullName : ''},<br/>
          Use the 6-digit One-Time Password (OTP) below to ${actionPhrase} on the CHMSU Laboratory Inventory &amp; Borrowing Management System:
        </p>
        <div style="margin: 22px 0; text-align: center; background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 12px; padding: 16px;">
          <span style="font-family: Consolas, monospace; font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #0369a1;">
            ${code}
          </span>
        </div>
        <p style="color: #64748b; font-size: 12px; line-height: 1.5;">
          This code expires in <strong>15 minutes</strong>. If you did not request this, you can safely ignore this email.
        </p>
      </div>
    </div>
  `;

  try {
    const info = await transporter.sendMail({
      from,
      to,
      subject,
      text: `Your CHMSU Lab System OTP code is: ${code} (expires in 15 minutes).`,
      html,
    });

    if (Array.isArray(info.rejected) && info.rejected.length > 0) {
      const err = new Error('The email address was rejected by the mail server. Please use a real, active CHMSU email.');
      err.statusCode = 400;
      throw err;
    }

    return info;
  } catch (err) {
    if (err.statusCode) throw err;
    console.error('SMTP send error:', err);
    const wrapped = new Error(
      'Unable to send OTP to that email address. Please verify the email is real and check SMTP settings.'
    );
    wrapped.statusCode = 400;
    throw wrapped;
  }
}

module.exports = {
  sendOtpEmail,
  verifyEmailDomainHasMx,
};
