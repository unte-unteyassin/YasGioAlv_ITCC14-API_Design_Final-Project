const crypto = require('crypto');

// Settings for the emailed sign-in code. All can be changed in .env.
const settings = () => ({
  ttlMinutes: Number(process.env.LOGIN_CODE_TTL_MINUTES) || 10,
  maxAttempts: Number(process.env.LOGIN_CODE_MAX_ATTEMPTS) || 5,
  resendCooldownSeconds: Number(process.env.LOGIN_CODE_RESEND_COOLDOWN_SECONDS) || 60,
  maxResends: Number(process.env.LOGIN_CODE_MAX_RESENDS) || 3,
});

// 6 random digits from a cryptographically secure source, e.g. "048213".
function generateCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

// The code is never stored in plain text. The hash is tied to its challenge,
// so the same code in another challenge gives a different hash.
function hashCode(challengeId, code) {
  return crypto.createHmac('sha256', process.env.JWT_SECRET).update(`${challengeId}:${code}`).digest('hex');
}

function codeMatches(challengeId, code, storedHash) {
  const a = Buffer.from(hashCode(challengeId, code), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// "juan.delacruz@my.xu.edu.ph" -> "ju***@my.xu.edu.ph"
function maskEmail(email) {
  const [local, domain] = email.split('@');
  return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
}

module.exports = { settings, generateCode, hashCode, codeMatches, maskEmail };
