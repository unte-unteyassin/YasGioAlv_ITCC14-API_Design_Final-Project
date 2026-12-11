// Single SQLite file acting as the whole database - zero setup, no external DB server
// needed. Matches the relational shape already defined in the group's OpenAPI spec
// (users, laboratories, reports, status_updates).
const path = require('path');
const Database = require('better-sqlite3');
require('./env');

const dbPath = process.env.DB_PATH || path.join(__dirname, '..', '..', 'database.sqlite');

const db = new Database(dbPath);

// Required for ON DELETE CASCADE / RESTRICT below to actually be enforced.
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  -- No ON DELETE CASCADE here on purpose: deleting a laboratory that still has
  -- reports referencing it must fail (409 Conflict), per the API design.
  CREATE TABLE IF NOT EXISTS laboratories (
    laboratory_code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    building TEXT NOT NULL,
    floor INTEGER
  );

  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    laboratory_code TEXT NOT NULL REFERENCES laboratories(laboratory_code),
    waste_type TEXT NOT NULL CHECK (
      waste_type IN ('pc_monitor', 'air_conditioner', 'lights_fans', 'other_electronics', 'other')
    ),
    description TEXT NOT NULL,
    photo_url TEXT,
    -- Energy fields: what the reporter saw. Used only for the kWh ESTIMATE.
    device_count INTEGER NOT NULL DEFAULT 1 CHECK (device_count BETWEEN 1 AND 100),
    hours_left_on REAL NOT NULL DEFAULT 1 CHECK (hours_left_on > 0 AND hours_left_on <= 72),
    observed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'resolved', 'rejected')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  -- Cascades on purpose: deleting a report must permanently delete its history too.
  CREATE TABLE IF NOT EXISTS status_updates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    admin_id INTEGER NOT NULL REFERENCES users(id),
    old_status TEXT NOT NULL,
    new_status TEXT NOT NULL,
    note TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  -- Second sign-in step. After a correct password the server emails a 6-digit
  -- code; only its HMAC hash is stored. A row is deleted once used, expired,
  -- or locked after too many wrong attempts.
  CREATE TABLE IF NOT EXISTS login_challenges (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    resend_count INTEGER NOT NULL DEFAULT 0,
    last_sent_at INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  -- Watts per device for each laboratory, copied by an admin from the device
  -- nameplate. Missing rows mean "use the typical default" (utils/energy.js).
  -- Deleted together with its laboratory.
  CREATE TABLE IF NOT EXISTS lab_device_wattages (
    laboratory_code TEXT NOT NULL REFERENCES laboratories(laboratory_code) ON DELETE CASCADE,
    waste_type TEXT NOT NULL CHECK (
      waste_type IN ('pc_monitor', 'air_conditioner', 'lights_fans', 'other_electronics', 'other')
    ),
    watts INTEGER NOT NULL CHECK (watts BETWEEN 1 AND 10000),
    PRIMARY KEY (laboratory_code, waste_type)
  );
`);

// Upgrade an older database.sqlite (made before the energy fields and the
// 'rejected' status existed). SQLite cannot change a CHECK constraint in place,
// so the reports table is rebuilt once and every existing row is copied over.
// Old reports get device_count 1, hours_left_on 1 and observed_at = created_at.
const reportColumns = db.prepare('PRAGMA table_info(reports)').all().map((c) => c.name);
if (!reportColumns.includes('device_count')) {
  db.pragma('foreign_keys = OFF');
  db.transaction(() => {
    db.exec(`
      CREATE TABLE reports_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id),
        laboratory_code TEXT NOT NULL REFERENCES laboratories(laboratory_code),
        waste_type TEXT NOT NULL CHECK (
          waste_type IN ('pc_monitor', 'air_conditioner', 'lights_fans', 'other_electronics', 'other')
        ),
        description TEXT NOT NULL,
        photo_url TEXT,
        -- Energy fields: what the reporter saw. Used only for the kWh ESTIMATE.
        device_count INTEGER NOT NULL DEFAULT 1 CHECK (device_count BETWEEN 1 AND 100),
        hours_left_on REAL NOT NULL DEFAULT 1 CHECK (hours_left_on > 0 AND hours_left_on <= 72),
        observed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'resolved', 'rejected')),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      INSERT INTO reports_new (id, user_id, laboratory_code, waste_type, description, photo_url,
                               observed_at, status, created_at, updated_at)
        SELECT id, user_id, laboratory_code, waste_type, description, photo_url,
               created_at, status, created_at, updated_at
        FROM reports;
      DROP TABLE reports;
      ALTER TABLE reports_new RENAME TO reports;
    `);
  })();
  db.pragma('foreign_keys = ON');
}

db.exec(`
  CREATE INDEX IF NOT EXISTS reports_by_laboratory ON reports(laboratory_code);
  CREATE INDEX IF NOT EXISTS status_updates_by_report ON status_updates(report_id);
`);

module.exports = db;
