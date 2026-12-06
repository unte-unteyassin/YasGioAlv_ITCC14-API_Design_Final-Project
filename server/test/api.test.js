// Run with: npm test
// Uses an in-memory SQLite database, so it never touches database.sqlite.
process.env.DB_PATH = ':memory:';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough';
process.env.LOGIN_RATE_LIMIT_MAX = '5';

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const bcrypt = require('bcryptjs');

const app = require('../src/app');
const userModel = require('../src/models/userModel');

const ADMIN = { name: 'Lab Admin', email: 'admin@test.io', password: 'AdminPass123' };
const STUDENT = { name: 'Juan Dela Cruz', email: 'juan@test.io', password: 'StudentPass123' };
const OTHER = { name: 'Maria Clara', email: 'maria@test.io', password: 'MariaPass123' };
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

async function login({ email, password }) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  assert.equal(res.status, 200);
  return res.body.token;
}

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
  const res = await request(app).post('/api/auth/register').send({ ...STUDENT, email: 'new@test.io', role: 'admin' });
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
  for (const photoUrl of ['not a url', 'javascript:alert(1)', 42]) {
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
  for (let i = 0; i < 6; i += 1) {
    res = await request(app).post('/api/auth/login').send({ email: STUDENT.email, password: 'wrong-password' });
  }
  assert.equal(res.status, 429);
  assert.equal(res.body.error, 'Too many requests');
});
