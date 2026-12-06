const rateLimit = require('express-rate-limit');

// Slows down password guessing on POST /auth/login. Defaults to 10 attempts
// per IP per 15 minutes; both can be changed in .env.
const loginLimiter = rateLimit({
  windowMs: Number(process.env.LOGIN_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  limit: Number(process.env.LOGIN_RATE_LIMIT_MAX) || 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      error: 'Too many requests',
      details: 'Too many login attempts. Please wait a few minutes and try again.',
    });
  },
});

module.exports = { loginLimiter };
