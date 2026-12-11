const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const userModel = require('../models/userModel');
const challengeModel = require('../models/loginChallengeModel');
const mailer = require('../utils/mailer');
const loginCode = require('../utils/loginCode');
const { signToken } = require('../utils/jwt');
const {
  isNonEmptyString, isValidEmail, isXuEmail, normalizeEmail, isValidLoginCode,
} = require('../utils/validators');

const XU_ONLY = 'Only Xavier University email addresses ending in @my.xu.edu.ph (students) or @xu.edu.ph (faculty, staff and laboratory technicians) may be used.';

// A challenge can still be resent for a while after its code expires; after
// that it is cleaned up and the user must sign in with their password again.
const CHALLENGE_GRACE_MS = 30 * 60 * 1000;

// Public registration always creates role "user" - an admin can never be
// self-registered. Use `npm run seed:admin` to create the first admin account.
function register(req, res) {
  const { name, password } = req.body || {};
  const email = normalizeEmail((req.body || {}).email);

  if (
    !isNonEmptyString(name, { min: 2, max: 100 }) ||
    !isValidEmail(email) ||
    !isNonEmptyString(password, { min: 8, max: 128 })
  ) {
    return res.status(400).json({
      error: 'Validation failed',
      details: 'name, a valid email, and a password of at least 8 characters are required.',
    });
  }
  if (!isXuEmail(email)) {
    return res.status(400).json({ error: 'Validation failed', details: XU_ONLY });
  }

  if (userModel.findByEmail(email)) {
    return res.status(409).json({
      error: 'Conflict',
      details: 'An account with this email already exists.',
    });
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  const user = userModel.create({ name: name.trim(), email, passwordHash, role: 'user' });

  res.status(201).json(userModel.toPublic(user));
}

function challengeResponse(challenge, user, message) {
  const s = loginCode.settings();
  const now = Date.now();
  const resendAt = challenge.last_sent_at + s.resendCooldownSeconds * 1000;
  return {
    verificationRequired: true,
    challengeId: challenge.id,
    email: loginCode.maskEmail(user.email),
    expiresAt: new Date(challenge.expires_at).toISOString(),
    expiresInSeconds: Math.max(0, Math.round((challenge.expires_at - now) / 1000)),
    resendAvailableInSeconds: Math.max(0, Math.ceil((resendAt - now) / 1000)),
    resendsRemaining: Math.max(0, s.maxResends - challenge.resend_count),
    message,
  };
}

const mailFailed = (res, err) => {
  console.error('[mail] Could not send sign-in code:', err.message);
  return res.status(503).json({
    error: 'Service unavailable',
    details: 'The verification email could not be sent. Please try again in a few minutes.',
  });
};

// Step 1: check the password, then email a one-time code. No token yet.
async function login(req, res) {
  const { password } = req.body || {};
  const email = normalizeEmail((req.body || {}).email);

  if (!isValidEmail(email) || !isNonEmptyString(password)) {
    return res.status(400).json({
      error: 'Validation failed',
      details: 'email and password are required.',
    });
  }
  if (!isXuEmail(email)) {
    return res.status(400).json({ error: 'Validation failed', details: XU_ONLY });
  }

  const user = userModel.findByEmail(email);
  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.status(401).json({
      error: 'Authentication required',
      details: 'Incorrect email or password.',
    });
  }

  const s = loginCode.settings();
  const now = Date.now();
  challengeModel.removeExpired(now - CHALLENGE_GRACE_MS);
  challengeModel.removeForUser(user.id);

  const id = crypto.randomUUID();
  const code = loginCode.generateCode();
  const challenge = challengeModel.create({
    id,
    userId: user.id,
    codeHash: loginCode.hashCode(id, code),
    expiresAt: now + s.ttlMinutes * 60 * 1000,
    now,
  });

  try {
    await mailer.sendLoginCode({ to: user.email, name: user.name, code, ttlMinutes: s.ttlMinutes });
  } catch (err) {
    challengeModel.remove(id);
    return mailFailed(res, err);
  }

  res.status(200).json(challengeResponse(challenge, user,
    `A 6-digit verification code has been sent to ${loginCode.maskEmail(user.email)}.`));
}

const challengeGone = (res) => res.status(401).json({
  error: 'Authentication required',
  details: 'This verification request has expired or is no longer valid. Please sign in again.',
});

// Step 2: exchange the emailed code for the JWT.
function verifyCode(req, res) {
  const { challengeId, code } = req.body || {};
  if (!isNonEmptyString(challengeId, { max: 64 }) || !isValidLoginCode(code)) {
    return res.status(400).json({
      error: 'Validation failed',
      details: 'challengeId and a 6-digit code are required.',
    });
  }

  const challenge = challengeModel.findById(challengeId);
  if (!challenge) return challengeGone(res);

  if (challenge.expires_at <= Date.now()) {
    return res.status(401).json({
      error: 'Authentication required',
      details: 'This verification code has expired. Please request a new code.',
    });
  }

  const s = loginCode.settings();
  if (!loginCode.codeMatches(challenge.id, code, challenge.code_hash)) {
    const updated = challengeModel.recordFailedAttempt(challenge.id);
    const left = s.maxAttempts - updated.attempts;
    if (left <= 0) {
      challengeModel.remove(challenge.id);
      return res.status(401).json({
        error: 'Authentication required',
        details: 'Too many incorrect codes were entered. Please sign in again to receive a new code.',
      });
    }
    return res.status(401).json({
      error: 'Authentication required',
      details: `The verification code is incorrect. ${left} ${left === 1 ? 'attempt' : 'attempts'} remaining.`,
    });
  }

  // Codes are single use.
  challengeModel.remove(challenge.id);
  const user = userModel.findById(challenge.user_id);
  if (!user) return challengeGone(res);

  res.status(200).json({ token: signToken(user), user: userModel.toPublic(user) });
}

// Sends a new code for the same sign-in attempt (the old code stops working).
async function resendCode(req, res) {
  const { challengeId } = req.body || {};
  if (!isNonEmptyString(challengeId, { max: 64 })) {
    return res.status(400).json({ error: 'Validation failed', details: 'challengeId is required.' });
  }

  const now = Date.now();
  const challenge = challengeModel.findById(challengeId);
  if (!challenge || challenge.expires_at + CHALLENGE_GRACE_MS <= now) return challengeGone(res);
  const user = userModel.findById(challenge.user_id);
  if (!user) return challengeGone(res);

  const s = loginCode.settings();
  if (challenge.resend_count >= s.maxResends) {
    return res.status(429).json({
      error: 'Too many requests',
      details: 'The maximum number of codes for this sign-in has been sent. Please sign in again.',
    });
  }
  const wait = Math.ceil((challenge.last_sent_at + s.resendCooldownSeconds * 1000 - now) / 1000);
  if (wait > 0) {
    res.set('Retry-After', String(wait));
    return res.status(429).json({
      error: 'Too many requests',
      details: `Please wait ${wait} seconds before requesting a new code.`,
    });
  }

  const code = loginCode.generateCode();
  const updated = challengeModel.replaceCode(challenge.id, {
    codeHash: loginCode.hashCode(challenge.id, code),
    expiresAt: now + s.ttlMinutes * 60 * 1000,
    now,
  });

  try {
    await mailer.sendLoginCode({ to: user.email, name: user.name, code, ttlMinutes: s.ttlMinutes });
  } catch (err) {
    return mailFailed(res, err);
  }

  res.status(200).json(challengeResponse(updated, user,
    `A new verification code has been sent to ${loginCode.maskEmail(user.email)}.`));
}

module.exports = { register, login, verifyCode, resendCode };
