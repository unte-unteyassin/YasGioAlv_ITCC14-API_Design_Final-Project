const { verifyToken } = require('../utils/jwt');
const userModel = require('../models/userModel');

// Every protected route expects: Authorization: Bearer <token>
function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const match = /^Bearer +([^\s]+)$/i.exec(header);

  if (!match) {
    return res.status(401).json({
      error: 'Authentication required',
      details: 'Provide a valid Bearer access token.',
    });
  }

  let payload;
  try {
    payload = verifyToken(match[1]);
  } catch {
    return res.status(401).json({
      error: 'Authentication required',
      details: 'Token is invalid or expired.',
    });
  }

  const user = Number.isSafeInteger(payload?.id) && userModel.findById(payload.id);
  if (!user) {
    return res.status(401).json({
      error: 'Authentication required',
      details: 'Account no longer exists.',
    });
  }
  req.user = user;
  next();
}

// Place AFTER authenticate on any route reserved for lab technicians/admins.
function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({
      error: 'Forbidden',
      details: 'Only administrators may manage laboratories or change report status.',
    });
  }
  next();
}

module.exports = { authenticate, requireAdmin };
