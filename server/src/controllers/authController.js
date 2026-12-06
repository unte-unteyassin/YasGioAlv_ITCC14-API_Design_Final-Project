const { writeTransaction } = require('../config/db');
const userModel = require('../models/userModel');
const httpError = require('../utils/httpError');
const { signToken } = require('../utils/jwt');
const { hashPassword, verifyPassword } = require('../utils/password');
const { hasOnlyFields, isNonEmptyString, isValidEmail } = require('../utils/validators');

// Public registration always creates role "user" - an admin can never be
// self-registered. Use `npm run seed:admin` to create the first admin account.
async function register(req, res) {
  const { name, email, password } = req.body || {};

  if (
    !hasOnlyFields(req.body, ['name', 'email', 'password']) ||
    !isNonEmptyString(name, { min: 2, max: 100 }) ||
    !isValidEmail(email) ||
    !isNonEmptyString(password, { min: 8, max: 128 })
  ) {
    return res.status(400).json({
      error: 'Validation failed',
      details: 'name, a valid email, and a password of at least 8 characters are required.',
    });
  }

  const passwordHash = await hashPassword(password);
  const user = writeTransaction(() => {
    if (userModel.findByEmail(email)) {
      throw httpError(409, 'An account with this email already exists.');
    }
    return userModel.create({ name, email, passwordHash });
  });

  res.status(201).json(userModel.toPublic(user));
}

async function login(req, res) {
  const { email, password } = req.body || {};

  if (!hasOnlyFields(req.body, ['email', 'password']) ||
      !isValidEmail(email) || typeof password !== 'string' ||
      [...password].length < 1 || [...password].length > 128) {
    return res.status(400).json({
      error: 'Validation failed',
      details: 'email and password are required.',
    });
  }

  const user = userModel.findByEmail(email);
  if (!user || !await verifyPassword(password, user.password)) {
    return res.status(401).json({
      error: 'Authentication required',
      details: 'Incorrect email or password.',
    });
  }

  const token = signToken(user);
  res.status(200).json({ token, user: userModel.toPublic(user) });
}

module.exports = { register, login };
