// Run with: npm test
// Uses an in-memory SQLite database, so it never touches database.sqlite.
process.env.DB_PATH = ':memory:';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough';
process.env.NODE_ENV = 'test';
process.env.LOGIN_RATE_LIMIT_MAX = '30';
process.env.CODE_RATE_LIMIT_MAX = '200';
delete process.env.SMTP_HOST;
delete process.env.EMAILJS_SERVICE_ID;
delete process.env.EMAILJS_TEMPLATE_ID;
delete process.env.EMAILJS_PUBLIC_KEY;
delete process.env.EMAILJS_PRIVATE_KEY; // never send real email from tests: codes go to mailer.devOutbox

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const bcrypt = require('bcryptjs');

const app = require('../src/app');
const userModel = require('../src/models/userModel');
const db = require('../src/config/db');
const mailer = require('../src/utils/mailer');

const ADMIN = { name: 'Lab Admin', email: 'labtech@xu.edu.ph', password: 'AdminPass123' };
const STUDENT = { name: 'Juan Dela Cruz', email: 'juan.delacruz@my.xu.edu.ph', password: 'StudentPass123' };
const OTHER = { name: 'Maria Clara', email: 'maria.clara@my.xu.edu.ph', password: 'MariaPass123' };
const LAB = { laboratoryCode: 'ICT-LAB-03', name: 'Computer Lab 3', building: 'ICT Building', floor: 2 };
const REPORT = {
  laboratoryCode: 'ICT-LAB-03',
  wasteType: 'air_conditioner',
  description: 'AC left running in an empty room.',
  deviceCount: 2,
  hoursLeftOn: 3,
  observedAt: '2026-01-15T18:30:00+08:00',
};

let adminToken;
let studentToken;
let otherToken;

const auth = (token) => ({ Authorization: `Bearer ${token}` });

// The last code "emailed" to this address (SMTP is off in tests).
const lastCodeFor = (email) => [...mailer.devOutbox].reverse().find((m) => m.to === email.toLowerCase()).code;

// Step 1: password -> challenge (a code is emailed).
async function startLogin({ email, password }) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  assert.equal(res.status, 200);
  return res.body;
}

// Full two-step sign-in: password, then the emailed code -> JWT.
async function login({ email, password }) {
  const { challengeId } = await startLogin({ email, password });
  const res = await request(app).post('/api/auth/verify-code').send({ challengeId, code: lastCodeFor(email) });
  assert.equal(res.status, 200);
  return res.body.token;
}

const wrongCode = (code) => String((Number(code) + 1) % 1000000).padStart(6, '0');

async function createReport(token, body = REPORT) {
  const res = await request(app).post('/api/reports').set(auth(token)).send(body);
  assert.equal(res.status, 201);
  return res.body;
}

before(async () => {
  userModel.create({ name: ADMIN.name, email: ADMIN.email, passwordHash: bcrypt.hashSync(ADMIN.password, 4), role: 'admin' });
  await request(app).post('/api/auth/register').send(STUDENT).expect(201);
  await request(app).post('/api/auth/register').send(OTHER).expect(201);
  adminToken = await login(ADMIN);
  studentToken = await login(STUDENT);
  otherToken = await login(OTHER);
  await request(app).post('/api/laboratories').set(auth(adminToken)).send(LAB).expect(201);
});

// ---------- Auth ----------

test('register never returns the password and always creates a user role', async () => {
  const res = await request(app).post('/api/auth/register').send({ ...STUDENT, email: 'new.student@my.xu.edu.ph', role: 'admin' });
  assert.equal(res.status, 201);
  assert.equal(res.body.role, 'user');
  assert.equal(res.body.password, undefined);
});

test('register with a duplicate email returns 409', async () => {
  const res = await request(app).post('/api/auth/register').send(STUDENT);
  assert.equal(res.status, 409);
});

test('register with invalid fields returns 400', async () => {
  const res = await request(app).post('/api/auth/register').send({ name: 'A', email: 'nope', password: 'short' });
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'Validation failed');
});

// ---------- XU email addresses only ----------

test('register rejects email addresses outside @my.xu.edu.ph and @xu.edu.ph', async () => {
  for (const email of ['someone@gmail.com', 'juan@xu.edu.ph.evil.com', 'juan@notxu.edu.ph', 'juan@student.xu.edu.ph']) {
    const res = await request(app).post('/api/auth/register').send({ ...STUDENT, email });
    assert.equal(res.status, 400, `${email} should be rejected`);
    assert.match(res.body.details, /@my\.xu\.edu\.ph/);
  }
});

test('register accepts staff @xu.edu.ph addresses and stores emails in lower case', async () => {
  const res = await request(app).post('/api/auth/register').send({ name: 'Prof. Santos', email: 'R.Santos@XU.edu.ph', password: 'FacultyPass123' });
  assert.equal(res.status, 201);
  assert.equal(res.body.email, 'r.santos@xu.edu.ph');
  const dup = await request(app).post('/api/auth/register').send({ name: 'Prof. Santos', email: 'r.santos@xu.edu.ph', password: 'FacultyPass123' });
  assert.equal(dup.status, 409);
});

test('login rejects non-XU email addresses before checking the password', async () => {
  const res = await request(app).post('/api/auth/login').send({ email: 'someone@gmail.com', password: 'whatever123' });
  assert.equal(res.status, 400);
});

// ---------- Two-step sign-in (emailed code) ----------

test('a correct password returns a verification challenge, not a token', async () => {
  const body = await startLogin(STUDENT);
  assert.equal(body.token, undefined);
  assert.equal(body.verificationRequired, true);
  assert.ok(body.challengeId);
  assert.equal(body.email, 'ju***@my.xu.edu.ph');
  assert.equal(body.expiresInSeconds, 600);
  assert.match(lastCodeFor(STUDENT.email), /^\d{6}$/);
});

test('a wrong password does not send a code', async () => {
  const before = mailer.devOutbox.length;
  const res = await request(app).post('/api/auth/login').send({ email: STUDENT.email, password: 'not-the-password' });
  assert.equal(res.status, 401);
  assert.equal(mailer.devOutbox.length, before);
});

test('the code is stored hashed, never in plain text', async () => {
  const { challengeId } = await startLogin(STUDENT);
  const row = db.prepare('SELECT * FROM login_challenges WHERE id = ?').get(challengeId);
  assert.notEqual(row.code_hash, lastCodeFor(STUDENT.email));
  assert.match(row.code_hash, /^[0-9a-f]{64}$/);
});

test('the correct code returns a JWT, and each code works only once', async () => {
  const { challengeId } = await startLogin(STUDENT);
  const code = lastCodeFor(STUDENT.email);
  const ok = await request(app).post('/api/auth/verify-code').send({ challengeId, code });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token);
  assert.equal(ok.body.user.email, STUDENT.email);
  assert.equal(ok.body.user.password, undefined);
  const again = await request(app).post('/api/auth/verify-code').send({ challengeId, code });
  assert.equal(again.status, 401);
});

test('verify-code validates its input', async () => {
  for (const body of [{}, { challengeId: 'x' }, { challengeId: 'x', code: '12345' }, { challengeId: 'x', code: 123456 }, { challengeId: 'x', code: 'abcdef' }]) {
    const res = await request(app).post('/api/auth/verify-code').send(body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const unknown = await request(app).post('/api/auth/verify-code').send({ challengeId: 'does-not-exist', code: '123456' });
  assert.equal(unknown.status, 401);
});

test('a wrong code reports the attempts left, and 5 wrong codes lock the challenge', async () => {
  const { challengeId } = await startLogin(OTHER);
  const code = lastCodeFor(OTHER.email);
  let res = await request(app).post('/api/auth/verify-code').send({ challengeId, code: wrongCode(code) });
  assert.equal(res.status, 401);
  assert.match(res.body.details, /4 attempts remaining/);
  for (let i = 0; i < 4; i += 1) {
    res = await request(app).post('/api/auth/verify-code').send({ challengeId, code: wrongCode(code) });
  }
  assert.match(res.body.details, /Too many incorrect codes/);
  // Even the right code no longer works.
  res = await request(app).post('/api/auth/verify-code').send({ challengeId, code });
  assert.equal(res.status, 401);
});

test('an expired code is refused', async () => {
  const { challengeId } = await startLogin(OTHER);
  db.prepare('UPDATE login_challenges SET expires_at = ? WHERE id = ?').run(Date.now() - 1000, challengeId);
  const res = await request(app).post('/api/auth/verify-code').send({ challengeId, code: lastCodeFor(OTHER.email) });
  assert.equal(res.status, 401);
  assert.match(res.body.details, /expired/);
});

test('signing in again cancels the previous code', async () => {
  const first = await startLogin(OTHER);
  const firstCode = lastCodeFor(OTHER.email);
  await startLogin(OTHER);
  const res = await request(app).post('/api/auth/verify-code').send({ challengeId: first.challengeId, code: firstCode });
  assert.equal(res.status, 401);
});

test('resend-code waits for the cooldown, then sends a new code that replaces the old one', async () => {
  const { challengeId } = await startLogin(OTHER);
  const oldCode = lastCodeFor(OTHER.email);
  const early = await request(app).post('/api/auth/resend-code').send({ challengeId });
  assert.equal(early.status, 429);
  assert.ok(early.headers['retry-after']);

  db.prepare('UPDATE login_challenges SET last_sent_at = last_sent_at - 61000 WHERE id = ?').run(challengeId);
  const res = await request(app).post('/api/auth/resend-code').send({ challengeId });
  assert.equal(res.status, 200);
  assert.equal(res.body.resendsRemaining, 2);
  const newCode = lastCodeFor(OTHER.email);

  if (newCode !== oldCode) {
    const old = await request(app).post('/api/auth/verify-code').send({ challengeId, code: oldCode });
    assert.equal(old.status, 401);
  }
  const ok = await request(app).post('/api/auth/verify-code').send({ challengeId, code: newCode });
  assert.equal(ok.status, 200);
});

test('resend-code stops after the maximum number of resends', async () => {
  const { challengeId } = await startLogin(OTHER);
  let res;
  for (let i = 0; i < 4; i += 1) {
    db.prepare('UPDATE login_challenges SET last_sent_at = last_sent_at - 61000 WHERE id = ?').run(challengeId);
    res = await request(app).post('/api/auth/resend-code').send({ challengeId });
  }
  assert.equal(res.status, 429);
  assert.match(res.body.details, /maximum number of codes/);
  assert.equal((await request(app).post('/api/auth/resend-code').send({})).status, 400);
  assert.equal((await request(app).post('/api/auth/resend-code').send({ challengeId: 'nope' })).status, 401);
});

test('if the email cannot be sent, login returns 503 and no challenge is kept', async () => {
  const original = mailer.sendLoginCode;
  mailer.sendLoginCode = async () => { throw new Error('SMTP down'); };
  const errLog = console.error;
  console.error = () => {};
  try {
    const before = db.prepare('SELECT COUNT(*) AS n FROM login_challenges').get().n;
    const res = await request(app).post('/api/auth/login').send({ email: OTHER.email, password: OTHER.password });
    assert.equal(res.status, 503);
    assert.equal(res.body.token, undefined);
    const after = db.prepare('SELECT COUNT(*) AS n FROM login_challenges').get().n;
    assert.ok(after <= before);
  } finally {
    mailer.sendLoginCode = original;
    console.error = errLog;
  }
});

test('malformed JSON returns 400 with a clear message', async () => {
  const res = await request(app).post('/api/auth/register').set('Content-Type', 'application/json').send('{bad json');
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'Validation failed');
  assert.match(res.body.details, /valid JSON/);
});

test('protected routes require a valid token', async () => {
  assert.equal((await request(app).get('/api/users/me')).status, 401);
  assert.equal((await request(app).get('/api/users/me').set(auth('garbage'))).status, 401);
  const me = await request(app).get('/api/users/me').set(auth(studentToken));
  assert.equal(me.status, 200);
  assert.equal(me.body.email, STUDENT.email);
});

// ---------- Laboratories ----------

test('only admins can create laboratories', async () => {
  const res = await request(app).post('/api/laboratories').set(auth(studentToken)).send({ ...LAB, laboratoryCode: 'X1' });
  assert.equal(res.status, 403);
});

test('laboratory floor must be a whole number from 0 to 100 or null', async () => {
  for (const floor of ['abc', 2.5, -1, 101]) {
    const res = await request(app).post('/api/laboratories').set(auth(adminToken)).send({ ...LAB, laboratoryCode: 'BAD-FLOOR', floor });
    assert.equal(res.status, 400, `floor ${JSON.stringify(floor)} should be rejected`);
  }
  const ok = await request(app).post('/api/laboratories').set(auth(adminToken)).send({ ...LAB, laboratoryCode: 'NO-FLOOR', floor: null });
  assert.equal(ok.status, 201);
  const badUpdate = await request(app).put('/api/laboratories/NO-FLOOR').set(auth(adminToken)).send({ name: 'Lab', building: 'ICT', floor: 'x' });
  assert.equal(badUpdate.status, 400);
});

test('duplicate laboratory code returns 409', async () => {
  const res = await request(app).post('/api/laboratories').set(auth(adminToken)).send(LAB);
  assert.equal(res.status, 409);
});

test('deleting a laboratory with reports returns 409', async () => {
  await request(app).post('/api/laboratories').set(auth(adminToken)).send({ ...LAB, laboratoryCode: 'IN-USE' }).expect(201);
  await createReport(studentToken, { ...REPORT, laboratoryCode: 'IN-USE' });
  const res = await request(app).delete('/api/laboratories/IN-USE').set(auth(adminToken));
  assert.equal(res.status, 409);
});

// ---------- Reports ----------

test('create report validates input and the laboratory', async () => {
  const bad = await request(app).post('/api/reports').set(auth(studentToken)).send({ ...REPORT, wasteType: 'banana' });
  assert.equal(bad.status, 400);
  const missingLab = await request(app).post('/api/reports').set(auth(studentToken)).send({ ...REPORT, laboratoryCode: 'NOPE' });
  assert.equal(missingLab.status, 404);
  const report = await createReport(studentToken);
  assert.equal(report.status, 'pending');
});

test('photoUrl must be an http(s) URL or null', async () => {
  for (const photoUrl of ['not a url', 'javascript:alert(1)', 'https://user:pass@example.com/image.jpg', 'https://example.com/a b.jpg', 42]) {
    const res = await request(app).post('/api/reports').set(auth(studentToken)).send({ ...REPORT, photoUrl });
    assert.equal(res.status, 400, `photoUrl ${JSON.stringify(photoUrl)} should be rejected`);
  }
  const ok = await createReport(studentToken, { ...REPORT, photoUrl: 'https://res.cloudinary.com/demo/image/upload/x.jpg' });
  assert.equal(ok.photoUrl, 'https://res.cloudinary.com/demo/image/upload/x.jpg');
});

test('list reports rejects invalid query parameters with 400', async () => {
  for (const qs of ['status=banana', 'wasteType=banana', 'mine=yes', 'page=0', 'page=-5', 'page=abc', 'limit=0', 'limit=101', 'laboratoryCode=bad%20code']) {
    const res = await request(app).get(`/api/reports?${qs}`).set(auth(studentToken));
    assert.equal(res.status, 400, `?${qs} should be rejected`);
  }
});

test('list reports filters and paginates', async () => {
  await createReport(otherToken);
  const mine = await request(app).get('/api/reports?mine=true&limit=100').set(auth(otherToken));
  assert.equal(mine.status, 200);
  assert.ok(mine.body.data.length >= 1);
  assert.ok(mine.body.data.every((r) => r.userId === mine.body.data[0].userId));
  const paged = await request(app).get('/api/reports?limit=1&page=1').set(auth(studentToken));
  assert.equal(paged.body.data.length, 1);
  assert.equal(paged.body.limit, 1);
  assert.ok(paged.body.total > 1);
});

test('non-numeric reportId returns 400 and unknown reportId returns 404', async () => {
  assert.equal((await request(app).get('/api/reports/abc').set(auth(studentToken))).status, 400);
  assert.equal((await request(app).get('/api/reports/999999').set(auth(studentToken))).status, 404);
});

test('users can only edit and delete their own pending reports', async () => {
  const report = await createReport(studentToken);
  const edit = { ...REPORT, description: 'Updated description here.' };
  assert.equal((await request(app).put(`/api/reports/${report.id}`).set(auth(otherToken)).send(edit)).status, 403);
  assert.equal((await request(app).put(`/api/reports/${report.id}`).set(auth(studentToken)).send(edit)).status, 200);
  assert.equal((await request(app).delete(`/api/reports/${report.id}`).set(auth(otherToken))).status, 403);
  assert.equal((await request(app).delete(`/api/reports/${report.id}`).set(auth(studentToken))).status, 204);
});

// ---------- Status workflow ----------

test('status change: invalid value is 400, wrong order is 409, valid steps record history', async () => {
  const report = await createReport(studentToken);
  const url = `/api/reports/${report.id}/status`;

  assert.equal((await request(app).patch(url).set(auth(studentToken)).send({ status: 'verified', note: 'Checked it.' })).status, 403);
  assert.equal((await request(app).patch(url).set(auth(adminToken)).send({ status: 'banana', note: 'Checked it.' })).status, 400);
  assert.equal((await request(app).patch(url).set(auth(adminToken)).send({ status: 'verified' })).status, 400);
  assert.equal((await request(app).patch(url).set(auth(adminToken)).send({ status: 'resolved', note: 'Skipping ahead.' })).status, 409);

  const verified = await request(app).patch(url).set(auth(adminToken)).send({ status: 'verified', note: 'Confirmed on site.' });
  assert.equal(verified.status, 200);
  assert.equal(verified.body.status, 'verified');

  // Once verified, the owner can no longer edit or delete it.
  assert.equal((await request(app).put(`/api/reports/${report.id}`).set(auth(studentToken)).send(REPORT)).status, 409);
  assert.equal((await request(app).delete(`/api/reports/${report.id}`).set(auth(studentToken))).status, 403);

  assert.equal((await request(app).patch(url).set(auth(adminToken)).send({ status: 'resolved', note: 'Turned it off.' })).status, 200);
  assert.equal((await request(app).patch(url).set(auth(adminToken)).send({ status: 'resolved', note: 'Again.' })).status, 409);

  const history = await request(app).get(`/api/reports/${report.id}/status-updates`).set(auth(studentToken));
  assert.equal(history.status, 200);
  assert.deepEqual(history.body.map((h) => [h.oldStatus, h.newStatus]), [['pending', 'verified'], ['verified', 'resolved']]);

  // Admin delete cascades the history.
  assert.equal((await request(app).delete(`/api/reports/${report.id}`).set(auth(adminToken))).status, 204);
  assert.equal((await request(app).get(`/api/reports/${report.id}/status-updates`).set(auth(adminToken))).status, 404);
});

test('rejecting a pending report needs a note and is final', async () => {
  const report = await createReport(studentToken);
  const url = `/api/reports/${report.id}/status`;
  assert.equal((await request(app).patch(url).set(auth(adminToken)).send({ status: 'rejected' })).status, 400);
  const rejected = await request(app).patch(url).set(auth(adminToken)).send({ status: 'rejected', note: 'Lab was in use, not waste.' });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.status, 'rejected');
  assert.equal((await request(app).patch(url).set(auth(adminToken)).send({ status: 'verified', note: 'Changed my mind.' })).status, 409);
  assert.equal((await request(app).put(`/api/reports/${report.id}`).set(auth(studentToken)).send(REPORT)).status, 409);
  const list = await request(app).get('/api/reports?status=rejected').set(auth(studentToken));
  assert.ok(list.body.data.some((r) => r.id === report.id));

  // A verified report can no longer be rejected.
  const other = await createReport(studentToken);
  const otherUrl = `/api/reports/${other.id}/status`;
  await request(app).patch(otherUrl).set(auth(adminToken)).send({ status: 'verified', note: 'Confirmed.' }).expect(200);
  assert.equal((await request(app).patch(otherUrl).set(auth(adminToken)).send({ status: 'rejected', note: 'Too late.' })).status, 409);
});

// ---------- Energy estimate ----------

test('energy fields are validated', async () => {
  const cases = [
    { deviceCount: 0 }, { deviceCount: 2.5 }, { deviceCount: 101 }, { deviceCount: '3' }, { deviceCount: undefined },
    { hoursLeftOn: 0 }, { hoursLeftOn: 73 }, { hoursLeftOn: 1.1 }, { hoursLeftOn: '2' },
    { observedAt: 'yesterday' }, { observedAt: '2026-01-15T18:30:00' }, { observedAt: '2999-01-01T00:00:00Z' },
  ];
  for (const change of cases) {
    const res = await request(app).post('/api/reports').set(auth(studentToken)).send({ ...REPORT, ...change });
    assert.equal(res.status, 400, `${JSON.stringify(change)} should be rejected`);
  }
});

test('estimated kWh = watts per device x count x hours, using default watts', async () => {
  const report = await createReport(studentToken, { ...REPORT, wasteType: 'pc_monitor', deviceCount: 10, hoursLeftOn: 3 });
  assert.equal(report.deviceCount, 10);
  assert.equal(report.hoursLeftOn, 3);
  assert.equal(report.observedAt, '2026-01-15T10:30:00.000Z');
  assert.deepEqual(report.energyEstimate, { wattsPerDevice: 150, wattsSource: 'default', estimatedKwh: 4.5 });
});

test('admins set nameplate watts per lab and the estimate uses them', async () => {
  await request(app).post('/api/laboratories').set(auth(adminToken)).send({ ...LAB, laboratoryCode: 'WATT-LAB' }).expect(201);
  const url = '/api/laboratories/WATT-LAB/wattages';

  assert.equal((await request(app).put(url).set(auth(studentToken)).send({ air_conditioner: 1950 })).status, 403);
  for (const body of [{}, { banana: 10 }, { air_conditioner: 0 }, { air_conditioner: 2.5 }, { air_conditioner: '1950' }]) {
    assert.equal((await request(app).put(url).set(auth(adminToken)).send(body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await request(app).get('/api/laboratories/NOPE/wattages').set(auth(adminToken))).status, 404);

  const set = await request(app).put(url).set(auth(adminToken)).send({ air_conditioner: 1950 });
  assert.equal(set.status, 200);
  const ac = set.body.wattsPerDevice.find((w) => w.wasteType === 'air_conditioner');
  assert.deepEqual(ac, { wasteType: 'air_conditioner', watts: 1950, source: 'laboratory' });

  const report = await createReport(studentToken, { ...REPORT, laboratoryCode: 'WATT-LAB', deviceCount: 2, hoursLeftOn: 3 });
  assert.deepEqual(report.energyEstimate, { wattsPerDevice: 1950, wattsSource: 'laboratory', estimatedKwh: 11.7 });

  // null goes back to the default.
  const reset = await request(app).put(url).set(auth(adminToken)).send({ air_conditioner: null });
  assert.equal(reset.body.wattsPerDevice.find((w) => w.wasteType === 'air_conditioner').source, 'default');

  // A lab with wattages but no reports can still be deleted; its wattages go with it.
  await request(app).post('/api/laboratories').set(auth(adminToken)).send({ ...LAB, laboratoryCode: 'TEMP-LAB' }).expect(201);
  await request(app).put('/api/laboratories/TEMP-LAB/wattages').set(auth(adminToken)).send({ pc_monitor: 200 }).expect(200);
  assert.equal((await request(app).delete('/api/laboratories/TEMP-LAB').set(auth(adminToken))).status, 204);
});

test('summary totals only count verified or resolved reports and skip rejected ones', async () => {
  await request(app).post('/api/laboratories').set(auth(adminToken)).send({ ...LAB, laboratoryCode: 'SUM-LAB' }).expect(201);
  const base = { ...REPORT, laboratoryCode: 'SUM-LAB', wasteType: 'pc_monitor', deviceCount: 10, hoursLeftOn: 2 };
  const a = await createReport(studentToken, base); // 3 kWh once verified
  const b = await createReport(studentToken, base); // stays pending
  const c = await createReport(studentToken, base); // rejected
  await request(app).patch(`/api/reports/${a.id}/status`).set(auth(adminToken)).send({ status: 'verified', note: 'Seen.' }).expect(200);
  await request(app).patch(`/api/reports/${c.id}/status`).set(auth(adminToken)).send({ status: 'rejected', note: 'Duplicate.' }).expect(200);
  assert.ok(b.id);

  assert.equal((await request(app).get('/api/reports/summary')).status, 401);
  const res = await request(app).get('/api/reports/summary').set(auth(studentToken));
  assert.equal(res.status, 200);
  assert.match(res.body.basis, /estimate/i);
  assert.match(res.body.basis, /Photos are evidence only/);
  assert.equal(res.body.defaultWattsPerDevice.pc_monitor, 150);
  const lab = res.body.byLaboratory.find((l) => l.laboratoryCode === 'SUM-LAB');
  assert.deepEqual(lab, { laboratoryCode: 'SUM-LAB', name: LAB.name, reports: 2, confirmedReports: 1, pendingReports: 1, estimatedKwh: 3 });
  assert.equal(res.body.byWasteType.length, 5);
  assert.ok(res.body.totals.estimatedKwh >= 3);
});

// ---------- Docs, 404s, rate limit ----------

test('API docs and spec are served', async () => {
  const spec = await request(app).get('/api/openapi.json');
  assert.equal(spec.status, 200);
  assert.equal(spec.body.openapi, '3.0.3');
  const docs = await request(app).get('/api/docs/');
  assert.equal(docs.status, 200);
  assert.match(docs.text, /swagger-ui/i);
});

test('unknown routes return 404 in the standard error shape', async () => {
  const res = await request(app).get('/api/nope');
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'Resource not found');
});

// Keep this last: it uses up the login attempts for this IP.
test('login is rate limited after repeated attempts', async () => {
  let res;
  for (let i = 0; i < 31; i += 1) {
    res = await request(app).post('/api/auth/login').send({ email: STUDENT.email, password: 'wrong-password' });
  }
  assert.equal(res.status, 429);
  assert.equal(res.body.error, 'Too many requests');
});
