// Run with: npm run seed:admin
// Public registration can only create role "user" accounts (by design), so
// this script is how the very first lab-technician/admin account gets made.
// (The server also does this by itself at startup whenever ADMIN_SEED_EMAIL and
// ADMIN_SEED_PASSWORD are set, see src/bootstrap.js.)
require('dotenv').config();
const { ensureAdmin } = require('./bootstrap');

const result = ensureAdmin();
if (!result.ok) {
  console.error(result.reason);
  process.exit(1);
}
if (!result.created) console.log(`Admin account ${process.env.ADMIN_SEED_EMAIL} already exists.`);
