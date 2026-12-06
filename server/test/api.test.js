const assert = require('node:assert/strict');
const { once } = require('node:events');
const test = require('node:test');

process.env.DB_PATH = ':memory:';
process.env.JWT_SECRET = require('node:crypto').randomBytes(32).toString('hex');

const app = require('../src/app');
const db = require('../src/config/db');
const users = require('../src/models/userModel');
const { hashPassword } = require('../src/utils/password');

test('user and lab technician workflows through the HTTP API', async (t) => {
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
    db.close();
  });
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;

  async function request(method, route, expected, { token, body } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + route, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const raw = await response.text();
    assert.equal(response.status, expected, `${method} ${route}: ${raw}`);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (expected >= 400) assert.equal(typeof data.error, 'string');
    return data;
  }

  const student = { name: 'EcoLab Student', email: 'student@example.test', password: '12345678'.repeat(10) };
  const admin = { email: 'technician@example.test', password: 'technician-password' };
  await request('GET', '/health', 200);
  await request('GET', '/users/me', 401);
  await request('POST', '/auth/register', 400, { body: { ...student, role: 'admin' } });
  const profile = await request('POST', '/auth/register', 201, { body: student });
  assert.equal(profile.role, 'user');
  assert.equal('password' in profile, false);
  await request('POST', '/auth/register', 409, { body: { ...student, email: student.email.toUpperCase() } });
  await request('POST', '/auth/login', 401, { body: { email: student.email, password: student.password + 'x' } });
  const { token: userToken } = await request('POST', '/auth/login', 200, {
    body: { email: student.email.toUpperCase(), password: student.password },
  });
  assert.deepEqual(await request('GET', '/users/me', 200, { token: userToken }), profile);

  users.create({ ...admin, name: 'Lab Technician', role: 'admin', passwordHash: await hashPassword(admin.password) });
  const { token: adminToken } = await request('POST', '/auth/login', 200, { body: admin });
  const laboratory = { laboratoryCode: 'ICT-LAB-03', name: 'Computer Lab 3', building: 'ICT Building', floor: 2 };
  const labPath = `/laboratories/${laboratory.laboratoryCode}`;
  await request('POST', '/laboratories', 403, { token: userToken, body: laboratory });
  await request('POST', '/laboratories', 400, { token: adminToken, body: { ...laboratory, floor: 2.5 } });
  assert.deepEqual(await request('POST', '/laboratories', 201, { token: adminToken, body: laboratory }), laboratory);
  await request('POST', '/laboratories', 409, { token: adminToken, body: laboratory });
  const updatedLab = await request('PUT', labPath, 200, {
    token: adminToken,
    body: { name: 'Computer Laboratory 3', building: laboratory.building },
  });
  assert.equal(updatedLab.floor, null);
  assert.deepEqual(await request('GET', labPath, 200, { token: userToken }), updatedLab);
  assert.deepEqual(await request('GET', '/laboratories?building=ICT+Building', 200, { token: userToken }), [updatedLab]);
  await request('GET', '/laboratories?building=', 400, { token: userToken });
  assert.deepEqual(await request('GET', '/laboratories?building=+', 200, { token: userToken }), []);

  const input = {
    laboratoryCode: laboratory.laboratoryCode,
    wasteType: 'air_conditioner',
    description: 'The air conditioner was left running after the last class.',
    photoUrl: 'https://res.cloudinary.com/example/image/upload/report.jpg',
  };
  await request('POST', '/reports', 400, { token: userToken, body: { ...input, photoUrl: 'invalid' } });
  await request('POST', '/reports', 404, { token: userToken, body: { ...input, laboratoryCode: 'UNKNOWN' } });
  const report = await request('POST', '/reports', 201, { token: userToken, body: input });
  assert.equal(report.status, 'pending');
  assert.equal(report.userId, profile.id);
  assert.equal(report.photoUrl, input.photoUrl);
  const reportPath = `/reports/${report.id}`;
  const historyPath = `${reportPath}/status-updates`;
  await request('DELETE', labPath, 409, { token: adminToken });
  await request('GET', '/reports?limit=101', 400, { token: userToken });
  const list = await request('GET', '/reports?mine=true&status=pending&page=1&limit=1', 200, { token: userToken });
  assert.deepEqual(list, { data: [report], page: 1, limit: 1, total: 1 });
  const unmatched = await request('GET', '/reports?laboratoryCode=missing+lab', 200, { token: userToken });
  assert.deepEqual(unmatched, { data: [], page: 1, limit: 20, total: 0 });
  await request('GET', '/reports?laboratoryCode=', 400, { token: userToken });

  const { laboratoryCode, wasteType } = input;
  const edit = { laboratoryCode, wasteType, description: 'A technician confirmed the room was empty.' };
  await request('PUT', reportPath, 403, { token: adminToken, body: edit });
  const edited = await request('PUT', reportPath, 200, { token: userToken, body: edit });
  assert.equal(edited.description, edit.description);
  assert.equal(edited.photoUrl, null);
  assert.deepEqual(await request('GET', historyPath, 200, { token: userToken }), []);

  const statusPath = `${reportPath}/status`;
  const verified = { status: 'verified', note: 'Confirmed that the unit was still on.' };
  const resolved = { status: 'resolved', note: 'Turned off the unit after the session.' };
  await request('PATCH', statusPath, 403, { token: userToken, body: verified });
  await request('PATCH', statusPath, 400, { token: adminToken, body: { ...verified, note: 'x' } });
  await request('PATCH', statusPath, 409, { token: adminToken, body: resolved });
  await request('PATCH', statusPath, 200, { token: adminToken, body: verified });
  await request('PATCH', statusPath, 400, { token: adminToken, body: { ...verified, status: 'pending' } });
  await request('PATCH', statusPath, 409, { token: adminToken, body: verified });
  await request('PUT', reportPath, 409, { token: userToken, body: edit });
  await request('DELETE', reportPath, 403, { token: userToken });

  await t.test('a failed history insert rolls back the report status', async (t) => {
    const logError = t.mock.method(console, 'error', () => {});
    db.exec(`
      CREATE TEMP TRIGGER reject_history BEFORE INSERT ON status_updates
      WHEN NEW.new_status = 'resolved'
      BEGIN SELECT RAISE(ABORT, 'simulated history insert failure'); END;
    `);
    try {
      await request('PATCH', statusPath, 500, { token: adminToken, body: resolved });
      assert.match(logError.mock.calls[0].arguments[0].message, /simulated history insert failure/);
      const current = await request('GET', reportPath, 200, { token: userToken });
      assert.equal(current.status, 'verified');
      assert.equal((await request('GET', historyPath, 200, { token: userToken })).length, 1);
    } finally {
      db.exec('DROP TRIGGER reject_history');
    }
  });

  await request('PATCH', statusPath, 200, { token: adminToken, body: resolved });
  await request('PATCH', statusPath, 409, { token: adminToken, body: verified });
  const history = await request('GET', historyPath, 200, { token: userToken });
  assert.deepEqual(history.map((entry) => [entry.oldStatus, entry.newStatus, entry.note]), [
    ['pending', 'verified', verified.note],
    ['verified', 'resolved', resolved.note],
  ]);
  await request('DELETE', reportPath, 204, { token: adminToken });
  await request('GET', historyPath, 404, { token: userToken });
  assert.equal(db.prepare('SELECT count(*) AS total FROM status_updates').get().total, 0);
  await request('DELETE', labPath, 204, { token: adminToken });
});
