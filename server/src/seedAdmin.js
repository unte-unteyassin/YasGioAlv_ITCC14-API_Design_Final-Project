require('./config/env');
const { writeTransaction } = require('./config/db');
const userModel = require('./models/userModel');
const { hashPassword } = require('./utils/password');
const { isNonEmptyString, isValidEmail } = require('./utils/validators');

async function seedAdmin() {
  const email = process.env.ADMIN_SEED_EMAIL;
  const password = process.env.ADMIN_SEED_PASSWORD;
  const name = process.env.ADMIN_SEED_NAME || 'Lab Technician Admin';
  if (!isValidEmail(email) || !isNonEmptyString(password, { min: 8, max: 128 }) ||
      !isNonEmptyString(name, { min: 2, max: 100 })) {
    throw new Error('Set a valid ADMIN_SEED_EMAIL and an 8–128 character ADMIN_SEED_PASSWORD in server/.env.');
  }

  const passwordHash = await hashPassword(password);
  const created = writeTransaction(() => {
    const existing = userModel.findByEmail(email);
    if (existing?.role === 'admin') return false;
    if (existing) throw new Error('This email belongs to a regular account. Choose a separate email for the admin.');
    userModel.create({ name, email, passwordHash, role: 'admin' });
    return true;
  });
  console.log(created ? `Admin account created: ${email}` : `Admin account already exists: ${email}`);
}

seedAdmin().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
