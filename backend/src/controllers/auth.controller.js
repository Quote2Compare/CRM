import crypto from 'crypto';
import { body } from 'express-validator';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { unauthorized, badRequest, notFoundErr } from '../utils/errors.js';
import { signAccessToken, signRefreshToken, verifyRefreshToken, hashToken, randomTokenHex } from '../utils/jwt.js';
import { config, isDev } from '../config/env.js';
import validate from '../middleware/validate.js';
import { sendRawEmail } from '../services/emailService.js';
import logActivity from '../utils/activityLogger.js';

// ── OTP helpers ────────────────────────────────────────────────
const OTP_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes

function generateOtp() {
  // 6-digit numeric OTP
  return crypto.randomInt(100000, 999999).toString();
}

function hashOtp(otp) {
  return crypto.createHash('sha256').update(otp).digest('hex');
}

/**
 * Sign a short-lived "pre-auth" token that only unlocks the verify-otp endpoint.
 * It carries NO role/access — just the user id and a "otp_pending" flag.
 */
function signOtpToken(userId) {
  return jwt.sign(
    { id: userId, stage: 'otp_pending' },
    config.jwt.secret,
    { expiresIn: '12m' }   // slightly longer than OTP expiry
  );
}

function verifyOtpToken(token) {
  const decoded = jwt.verify(token, config.jwt.secret);
  if (decoded.stage !== 'otp_pending') throw new Error('Invalid token stage');
  return decoded;
}

// ── Email sender ───────────────────────────────────────────────
async function sendOtpEmail(user, otp) {
  const digits = otp.split('');
  const digitHtml = digits.map((d) => `
    <td style="padding:0 4px;">
      <div style="width:38px;height:48px;background:#F5F3FF;border:2px solid #C4B5FD;
                  border-radius:10px;text-align:center;line-height:48px;
                  font-size:24px;font-weight:800;color:#1E1B4B;font-family:monospace;">
        ${d}
      </div>
    </td>`).join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F0F2FA;font-family:Inter,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F0F2FA;padding:32px 16px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0"
             style="max-width:420px;background:#ffffff;border-radius:16px;
                    overflow:hidden;border:1px solid #E0E5F0;
                    box-shadow:0 4px 24px rgba(79,70,229,.10);">

        <!-- Header -->
        <tr>
          <td style="background:linear-gradient(135deg,#1E1B4B 0%,#3730A3 50%,#4F46E5 100%);
                     padding:24px 28px 20px;">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td>
                  <div style="width:36px;height:36px;background:rgba(255,255,255,.15);
                              border-radius:10px;text-align:center;line-height:36px;
                              display:inline-block;vertical-align:middle;margin-right:10px;">
                    <span style="color:#fff;font-size:14px;font-weight:800;">OR</span>
                  </div>
                  <span style="color:rgba(255,255,255,.9);font-size:13px;
                               font-weight:600;vertical-align:middle;">Oracle RMS London North</span>
                </td>
              </tr>
              <tr>
                <td style="padding-top:14px;">
                  <p style="margin:0;color:rgba(255,255,255,.95);font-size:18px;font-weight:700;">
                    Login Verification
                  </p>
                  <p style="margin:4px 0 0;color:rgba(165,180,252,.9);font-size:12px;">
                    Two-factor authentication code
                  </p>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- Body -->
        <tr>
          <td style="padding:28px 28px 20px;text-align:center;">
            <p style="margin:0 0 6px;color:#374151;font-size:14px;font-weight:500;">
              Hi <strong style="color:#1E1B4B;">${user.firstName}</strong>,
            </p>
            <p style="margin:0 0 24px;color:#6B7280;font-size:13px;line-height:1.5;">
              Use this code to complete your sign-in. It expires in <strong>10 minutes</strong>.
            </p>

            <!-- OTP digits -->
            <table cellpadding="0" cellspacing="0" style="margin:0 auto 20px;">
              <tr>${digitHtml}</tr>
            </table>

            <!-- Timer note -->
            <div style="display:inline-block;background:#FEF3C7;border:1px solid #FDE68A;
                        border-radius:8px;padding:6px 14px;margin-bottom:16px;">
              <p style="margin:0;color:#92400E;font-size:12px;font-weight:600;">
                ⏱ Expires in 10 minutes
              </p>
            </div>

            <p style="margin:0;color:#9CA3AF;font-size:11px;line-height:1.6;">
              If you didn't attempt to log in, ignore this email or<br>
              contact your administrator immediately.
            </p>
          </td>
        </tr>

        <!-- Divider -->
        <tr>
          <td style="padding:0 28px;">
            <div style="height:1px;background:#F3F4F6;"></div>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="padding:14px 28px;text-align:center;">
            <p style="margin:0;color:#9CA3AF;font-size:11px;">
              Oracle RMS London North &nbsp;&middot;&nbsp; Private system &nbsp;&middot;&nbsp; Authorised users only
            </p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

  await sendRawEmail({
    to: user.email,
    subject: `${otp} — Your Oracle RMS login code`,
    html,
  });
}

// ── Validation schemas ─────────────────────────────────────────
export const loginValidation = [
  body('email').isEmail().withMessage('A valid email is required').normalizeEmail(),
  body('password').isString().isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
];

export const verifyOtpValidation = [
  body('otpToken').isString().notEmpty().withMessage('OTP token is required'),
  body('otp').isString().isLength({ min: 6, max: 6 }).withMessage('OTP must be 6 digits'),
];

export const forgotPasswordValidation = [
  body('email').isEmail().withMessage('A valid email is required').normalizeEmail(),
];

// ── POST /auth/login ───────────────────────────────────────────
// Step 1: verify password &rarr; send OTP &rarr; return otpToken (not a full session)
export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
  if (!user) throw unauthorized('Invalid email or password.');
  if (!user.isActive) throw unauthorized('Account is deactivated. Contact your administrator.');

  const isMatch = await user.comparePassword(password);
  if (!isMatch) throw unauthorized('Invalid email or password.');

  // Generate OTP
  const otp = generateOtp();
  user.otpHash = hashOtp(otp);
  user.otpExpires = new Date(Date.now() + OTP_EXPIRY_MS);
  await user.save();

  // Log OTP only in development (never in production — defeats MFA)
  if (isDev) console.log(`[auth] OTP for ${user.email} : ${otp}`);

  // Return otpToken IMMEDIATELY — don't wait for email delivery
  const otpToken = signOtpToken(user._id);
  res.json({
    message: 'OTP sent to your registered email address.',
    otpToken,
    emailHint: maskEmail(user.email),
  });

  // Send email in background AFTER response is sent
  sendOtpEmail(user, otp)
    .then(() => console.log(`[auth] OTP email sent successfully to ${user.email}`))
    .catch((err) => console.error(`[auth] OTP email FAILED for ${user.email}: ${err.message}`));
});

// ── POST /auth/verify-otp ──────────────────────────────────────
// Step 2: verify OTP &rarr; issue real accessToken + refreshToken
export const verifyOtp = asyncHandler(async (req, res) => {
  const { otpToken, otp } = req.body;

  // Verify pre-auth token
  let decoded;
  try {
    decoded = verifyOtpToken(otpToken);
  } catch {
    throw unauthorized('OTP session expired or invalid. Please log in again.');
  }

  const user = await User.findById(decoded.id).select('+otpHash');
  if (!user || !user.isActive) throw unauthorized('User not found or inactive.');

  // Check OTP not expired
  if (!user.otpHash || !user.otpExpires || user.otpExpires < new Date()) {
    throw unauthorized('OTP has expired. Please log in again.');
  }

  // Constant-time comparison via hash
  if (user.otpHash !== hashOtp(otp.trim())) {
    throw unauthorized('Incorrect OTP. Please try again.');
  }

  // OTP valid — clear it (single use)
  user.otpHash = null;
  user.otpExpires = null;
  user.lastLoginAt = new Date();

  // Issue real session tokens
  const payload = { id: user._id, role: user.role, email: user.email };
  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken(payload);
  user.refreshTokenHash = hashToken(refreshToken);
  await user.save();

  await logActivity({
    type: 'login',
    description: `${user.firstName} ${user.lastName} logged in (OTP verified)`,
    entityType: 'user',
    entityId: user._id,
    performedBy: user._id,
  });

  res.cookie('refreshToken', refreshToken, {
    httpOnly: true,
    secure: config.env === 'production',
    sameSite: config.env === 'production' ? 'none' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  res.json({
    message: 'Login successful',
    accessToken,
    user: user.toSafeObject(),
  });
});

// ── POST /auth/resend-otp ──────────────────────────────────────
export const resendOtp = asyncHandler(async (req, res) => {
  const { otpToken } = req.body;

  let decoded;
  try {
    decoded = verifyOtpToken(otpToken);
  } catch {
    throw unauthorized('Session expired. Please log in again.');
  }

  const user = await User.findById(decoded.id);
  if (!user || !user.isActive) throw unauthorized('User not found.');

  const otp = generateOtp();
  user.otpHash = hashOtp(otp);
  user.otpExpires = new Date(Date.now() + OTP_EXPIRY_MS);
  await user.save();

  // Log OTP only in development
  if (isDev) console.log(`[auth] OTP for ${user.email} : ${otp}`);

  // Respond immediately, send email in background
  res.json({ message: 'A new OTP has been sent to your email.' });

  sendOtpEmail(user, otp)
    .then(() => console.log(`[auth] OTP resend sent successfully to ${user.email}`))
    .catch((err) => console.error(`[auth] OTP resend FAILED for ${user.email}: ${err.message}`));
});

// ── POST /auth/logout ──────────────────────────────────────────
export const logout = asyncHandler(async (req, res) => {
  if (req.user) {
    req.user.refreshTokenHash = null;
    await req.user.save();
    await logActivity({
      type: 'logout',
      description: `${req.user.firstName} ${req.user.lastName} logged out`,
      entityType: 'user',
      entityId: req.user._id,
      performedBy: req.user._id,
    });
  }
  res.clearCookie('refreshToken');
  res.json({ message: 'Logged out successfully' });
});

// ── POST /auth/refresh ─────────────────────────────────────────
export const refresh = asyncHandler(async (req, res) => {
  // Only accept refresh token from httpOnly cookie — never from body (security)
  const token = req.cookies?.refreshToken;
  if (!token) throw unauthorized('Refresh token required.');

  let decoded;
  try {
    decoded = verifyRefreshToken(token);
  } catch {
    throw unauthorized('Invalid or expired refresh token.');
  }

  const user = await User.findById(decoded.id);
  if (!user || !user.isActive) throw unauthorized('User not found or inactive.');

  if (!user.refreshTokenHash || user.refreshTokenHash !== hashToken(token)) {
    throw unauthorized('Refresh token does not match. Please log in again.');
  }

  const payload = { id: user._id, role: user.role, email: user.email };
  const accessToken = signAccessToken(payload);
  const newRefreshToken = signRefreshToken(payload);

  user.refreshTokenHash = hashToken(newRefreshToken);
  await user.save();

  res.cookie('refreshToken', newRefreshToken, {
    httpOnly: true,
    secure: config.env === 'production',
    sameSite: config.env === 'production' ? 'none' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  res.json({ accessToken, message: 'Token refreshed' });
});

// ── POST /auth/forgot-password ─────────────────────────────────
export const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const user = await User.findOne({ email: email.toLowerCase() });

  if (!user) return res.json({ message: 'If that email exists, a reset link has been sent.' });

  const resetToken = randomTokenHex(32);
  user.resetTokenHash = hashToken(resetToken);
  user.resetTokenExpires = new Date(Date.now() + 60 * 60 * 1000);
  await user.save();

  const resetUrl = `${config.clientUrl}/reset-password?token=${resetToken}`;
  try {
    await sendRawEmail({
      to: user.email,
      subject: 'Oracle RMS London North — Password Reset',
      html: `<div style="font-family:Arial,sans-serif;padding:24px;color:#1e293b;">
        <h2>Password Reset Request</h2>
        <p>You requested a password reset for your Oracle RMS London North CRM account.</p>
        <p><a href="${resetUrl}" style="background:#1e3a5f;color:#fff;padding:10px 20px;border-radius:4px;text-decoration:none;">Reset Password</a></p>
        <p style="color:#64748b;font-size:12px;">If you did not request this, you can safely ignore this email.</p>
      </div>`,
    });
  } catch (err) {
    console.warn('[auth] Failed to send reset email:', err.message);
  }

  res.json({ message: 'If that email exists, a reset link has been sent.' });
});

// ── GET /auth/me ───────────────────────────────────────────────
export const me = asyncHandler(async (req, res) => {
  // req.user is already attached by protect middleware — no extra DB hit needed
  res.json({ user: req.user.toSafeObject() });
});

// ── POST /auth/reset-password ──────────────────────────────────
export const resetPasswordValidation = [
  body('token').isString().notEmpty().withMessage('Reset token is required'),
  body('password').isString().isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
];

export const resetPassword = asyncHandler(async (req, res) => {
  const { token, password } = req.body;

  const tokenHash = hashToken(token);
  const user = await User.findOne({
    resetTokenHash: tokenHash,
    resetTokenExpires: { $gt: new Date() },
  });

  if (!user) throw badRequest('Reset link is invalid or has expired. Please request a new one.');

  user.password          = password; // pre-save hook re-hashes
  user.resetTokenHash    = null;
  user.resetTokenExpires = null;
  // Invalidate all sessions on password reset
  user.refreshTokenHash  = null;
  await user.save();

  await logActivity({
    type: 'update',
    description: `${user.firstName} ${user.lastName} reset their password`,
    entityType: 'user',
    entityId: user._id,
    performedBy: user._id,
  });

  res.json({ message: 'Password reset successful. You can now log in with your new password.' });
});

// ── Utility ───────────────────────────────────────────────────
function maskEmail(email) {
  const [local, domain] = email.split('@');
  const masked = local.length <= 2
    ? local[0] + '***'
    : local.slice(0, 2) + '***';
  return `${masked}@${domain}`;
}
