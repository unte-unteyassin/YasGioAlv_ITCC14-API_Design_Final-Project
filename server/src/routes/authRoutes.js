const express = require('express');
const authController = require('../controllers/authController');
const { loginLimiter, codeLimiter } = require('../middleware/rateLimit');

const router = express.Router();

// Express 4 does not catch errors from async handlers; pass them to errorHandler.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

router.post('/register', authController.register);
router.post('/login', loginLimiter, wrap(authController.login));
router.post('/verify-code', codeLimiter, authController.verifyCode);
router.post('/resend-code', codeLimiter, wrap(authController.resendCode));

module.exports = router;
