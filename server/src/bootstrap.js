// Runs every time the server starts. On free hosting (Render's free tier) the
// SQLite file is wiped whenever the service restarts, sleeps or redeploys, so
// this recreates the starting data from environment variables:
//  - the admin (lab technician) account from ADMIN_SEED_EMAIL / ADMIN_SEED_PASSWORD
//  - the six Computer Studies laboratories when SEED_DEMO_LABS=true and no lab exists yet
// Both steps do nothing if their data is already there.
const bcrypt = require('bcryptjs');
const db = require('./config/db');
const userModel = require('./models/userModel');
const laboratoryModel = require('./models/laboratoryModel');
const { isXuEmail, normalizeEmail } = require('./utils/validators');

const DEMO_LABS = ['A', 'B', 'C', 'D', 'E', 'F'].map((c, i) => ({
  laboratoryCode: c,
  name: `Computer Laboratory ${c}`,
  building: 'Computer Studies Building',
  floor: (i % 3) + 1,
}));

function ensureAdmin({ log = console.log } = {}) {
  const email = normalizeEmail(process.env.ADMIN_SEED_EMAIL);
  const password = process.env.ADMIN_SEED_PASSWORD;
  const name = process.env.ADMIN_SEED_NAME || 'Lab Technician Admin';

  if (!email || !password) return { ok: false, reason: 'Set ADMIN_SEED_EMAIL and ADMIN_SEED_PASSWORD to create the admin account.' };
  if (!isXuEmail(email)) return { ok: false, reason: 'ADMIN_SEED_EMAIL must be a Xavier University address ending in @xu.edu.ph or @my.xu.edu.ph.' };

  const existing = userModel.findByEmail(email);
  if (existing) {
    if (existing.role !== 'admin') {
      db.prepare(`UPDATE users SET role = 'admin' WHERE lower(email) = ?`).run(email);
      log(`Existing user ${email} promoted to admin.`);
    }
    return { ok: true, created: false };
  }
  userModel.create({ name, email, passwordHash: bcrypt.hashSync(password, 10), role: 'admin' });
  log(`Admin account created: ${email}`);
  return { ok: true, created: true };
}

function ensureDemoLabs({ log = console.log } = {}) {
  if (laboratoryModel.list().length > 0) return 0;
  DEMO_LABS.forEach((lab) => laboratoryModel.create(lab));
  log(`Added ${DEMO_LABS.length} demo laboratories.`);
  return DEMO_LABS.length;
}

function bootstrap({ log = console.log } = {}) {
  if (process.env.ADMIN_SEED_EMAIL || process.env.ADMIN_SEED_PASSWORD) {
    const result = ensureAdmin({ log });
    if (!result.ok) log(`[bootstrap] Admin not created: ${result.reason}`);
  }
  if (process.env.SEED_DEMO_LABS === 'true') ensureDemoLabs({ log });
}

module.exports = { bootstrap, ensureAdmin, ensureDemoLabs, DEMO_LABS };
