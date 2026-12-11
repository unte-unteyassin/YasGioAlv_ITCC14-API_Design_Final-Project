const rateLimit = require('express-rate-limit');

const tooMany = (details) => (req, res) => {
  res.status(429).json({ error: 'Too many requests', details });
};

// Slows down password guessing on POST /auth/login. Defaults to 10 attempts
// per IP per 15 minutes; both can be changed in .env.
const loginLimiter = rateLimit({
  windowMs: Number(process.env.LOGIN_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  limit: Number(process.env.LOGIN_RATE_LIMIT_MAX) || 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: tooMany('Too many login attempts. Please wait a few minutes and try again.'),
});

// Limits POST /auth/verify-code and /auth/resend-code per IP (default 20 per
// 15 minutes). Each code also locks itself after 5 wrong attempts.
const codeLimiter = rateLimit({
  windowMs: Number(process.env.LOGIN_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  limit: Number(process.env.CODE_RATE_LIMIT_MAX) || 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: tooMany('Too many verification attempts. Please wait a few minutes and try again.'),
});

module.exports = { loginLimiter, codeLimiter };
