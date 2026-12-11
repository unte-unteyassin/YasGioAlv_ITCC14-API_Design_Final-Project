const db = require('../config/db');

function create({ id, userId, codeHash, expiresAt, now }) {
  db.prepare(
    `INSERT INTO login_challenges (id, user_id, code_hash, expires_at, last_sent_at) VALUES (?, ?, ?, ?, ?)`
  ).run(id, userId, codeHash, expiresAt, now);
  return findById(id);
}

function findById(id) {
  return db.prepare(`SELECT * FROM login_challenges WHERE id = ?`).get(id);
}

function recordFailedAttempt(id) {
  db.prepare(`UPDATE login_challenges SET attempts = attempts + 1 WHERE id = ?`).run(id);
  return findById(id);
}

// A resend replaces the code, restarts the expiry and the attempt count.
function replaceCode(id, { codeHash, expiresAt, now }) {
  db.prepare(
    `UPDATE login_challenges
        SET code_hash = ?, expires_at = ?, attempts = 0, resend_count = resend_count + 1, last_sent_at = ?
      WHERE id = ?`
  ).run(codeHash, expiresAt, now, id);
  return findById(id);
}

function remove(id) {
  db.prepare(`DELETE FROM login_challenges WHERE id = ?`).run(id);
}

// Only one pending code per user: signing in again cancels the older one.
function removeForUser(userId) {
  db.prepare(`DELETE FROM login_challenges WHERE user_id = ?`).run(userId);
}

function removeExpired(now) {
  db.prepare(`DELETE FROM login_challenges WHERE expires_at <= ?`).run(now);
}

module.exports = { create, findById, recordFailedAttempt, replaceCode, remove, removeForUser, removeExpired };
