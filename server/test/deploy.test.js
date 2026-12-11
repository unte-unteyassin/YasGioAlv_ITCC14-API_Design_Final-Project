// Run with: npm test
// Covers the pieces used by the public (Render) deployment: EmailJS and Brevo email,
// startup seeding, and serving the built frontend from the API server.
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DB_PATH = ':memory:';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough';
process.env.NODE_ENV = 'test';
delete process.env.SMTP_HOST;
delete process.env.BREVO_API_KEY;
delete process.env.EMAILJS_SERVICE_ID;
delete process.env.EMAILJS_TEMPLATE_ID;
delete process.env.EMAILJS_PUBLIC_KEY;
delete process.env.EMAILJS_PRIVATE_KEY;

const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecolab-dist-'));
fs.writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><title>XU EcoLab</title>');
process.env.FRONTEND_DIST = distDir;
process.env.RENDER = 'true';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const app = require('../src/app');
const mailer = require('../src/utils/mailer');
const { bootstrap, DEMO_LABS } = require('../src/bootstrap');
const userModel = require('../src/models/userModel');
const laboratoryModel = require('../src/models/laboratoryModel');

after(() => fs.rmSync(distDir, { recursive: true, force: true }));

test('parseAddress reads "Name <email>" and a bare email', () => {
  assert.deepEqual(mailer.parseAddress('XU EcoLab <eco@gmail.com>'), { name: 'XU EcoLab', email: 'eco@gmail.com' });
  assert.deepEqual(mailer.parseAddress('"XU EcoLab" <eco@gmail.com>'), { name: 'XU EcoLab', email: 'eco@gmail.com' });
  assert.deepEqual(mailer.parseAddress('eco@gmail.com'), { email: 'eco@gmail.com' });
});

test('sign-in code is sent through the Brevo API when BREVO_API_KEY is set', async () => {
  const realFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, opts) => {
    calls.push({ url, opts });
    return { ok: true, status: 201, text: async () => '{}' };
  };
  process.env.BREVO_API_KEY = 'test-key';
  process.env.MAIL_FROM = 'XU EcoLab <eco@gmail.com>';
  try {
    assert.equal(mailer.isConfigured(), true);
    const before = mailer.devOutbox.length;
    await mailer.sendLoginCode({ to: 'juan@my.xu.edu.ph', name: 'Juan', code: '123456', ttlMinutes: 10 });
    assert.equal(mailer.devOutbox.length, before, 'nothing goes to the dev outbox');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(calls[0].opts.headers['api-key'], 'test-key');
    const body = JSON.parse(calls[0].opts.body);
    assert.deepEqual(body.sender, { name: 'XU EcoLab', email: 'eco@gmail.com' });
    assert.deepEqual(body.to, [{ email: 'juan@my.xu.edu.ph' }]);
    assert.match(body.subject, /123456/);

    global.fetch = async () => ({ ok: false, status: 401, text: async () => '{"message":"Key not found"}' });
    await assert.rejects(
      mailer.sendLoginCode({ to: 'juan@my.xu.edu.ph', name: 'Juan', code: '123456', ttlMinutes: 10 }),
      /Brevo email API returned 401/,
    );
  } finally {
    global.fetch = realFetch;
    delete process.env.BREVO_API_KEY;
    delete process.env.MAIL_FROM;
  }
});

test('sign-in code is sent through the EmailJS API when it is configured, before Brevo', async () => {
  const realFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, opts) => {
    calls.push({ url, opts });
    return { ok: true, status: 200, text: async () => 'OK' };
  };
  process.env.EMAILJS_SERVICE_ID = 'service_test';
  process.env.EMAILJS_TEMPLATE_ID = 'template_test';
  process.env.EMAILJS_PUBLIC_KEY = 'public-key';
  process.env.EMAILJS_PRIVATE_KEY = 'private-key';
  process.env.BREVO_API_KEY = 'brevo-key';
  try {
    assert.equal(mailer.isConfigured(), true);
    assert.equal(mailer.provider(), 'emailjs');
    const before = mailer.devOutbox.length;
    await mailer.sendLoginCode({ to: 'juan@my.xu.edu.ph', name: 'Juan', code: '654321', ttlMinutes: 10 });
    assert.equal(mailer.devOutbox.length, before, 'nothing goes to the dev outbox');
    assert.equal(calls.length, 1, 'only EmailJS is called');
    assert.equal(calls[0].url, 'https://api.emailjs.com/api/v1.0/email/send');
    assert.equal(calls[0].opts.method, 'POST');
    const body = JSON.parse(calls[0].opts.body);
    assert.equal(body.service_id, 'service_test');
    assert.equal(body.template_id, 'template_test');
    assert.equal(body.user_id, 'public-key');
    assert.equal(body.accessToken, 'private-key');
    assert.equal(body.template_params.to_email, 'juan@my.xu.edu.ph');
    assert.equal(body.template_params.to_name, 'Juan');
    assert.equal(body.template_params.code, '654321');
    assert.equal(body.template_params.ttl_minutes, 10);
    assert.match(body.template_params.subject, /654321/);

    delete process.env.EMAILJS_PRIVATE_KEY;
    await mailer.sendLoginCode({ to: 'juan@my.xu.edu.ph', name: 'Juan', code: '111111', ttlMinutes: 10 });
    assert.equal(JSON.parse(calls[1].opts.body).accessToken, undefined, 'private key is optional');

    global.fetch = async () => ({ ok: false, status: 403, text: async () => 'API calls are disabled for non-browser applications' });
    await assert.rejects(
      mailer.sendLoginCode({ to: 'juan@my.xu.edu.ph', name: 'Juan', code: '123456', ttlMinutes: 10 }),
      /EmailJS API returned 403: API calls are disabled/,
    );

    delete process.env.EMAILJS_TEMPLATE_ID;
    assert.equal(mailer.provider(), 'brevo', 'falls back to Brevo when EmailJS is incomplete');
    delete process.env.BREVO_API_KEY;
    assert.equal(mailer.provider(), 'console');
  } finally {
    global.fetch = realFetch;
    for (const k of ['EMAILJS_SERVICE_ID', 'EMAILJS_TEMPLATE_ID', 'EMAILJS_PUBLIC_KEY', 'EMAILJS_PRIVATE_KEY', 'BREVO_API_KEY']) delete process.env[k];
  }
});

test('startup creates the admin and demo labs once, and only for XU emails', () => {
  const logs = [];
  const log = (m) => logs.push(m);
  process.env.ADMIN_SEED_EMAIL = 'not-xu@gmail.com';
  process.env.ADMIN_SEED_PASSWORD = 'AdminPass123';
  bootstrap({ log });
  assert.equal(userModel.findByEmail('not-xu@gmail.com'), undefined);
  assert.match(logs.join('\n'), /Xavier University/);

  process.env.ADMIN_SEED_EMAIL = 'labtech@xu.edu.ph';
  process.env.SEED_DEMO_LABS = 'true';
  bootstrap({ log });
  bootstrap({ log }); // second start: nothing new
  assert.equal(userModel.findByEmail('labtech@xu.edu.ph').role, 'admin');
  assert.equal(laboratoryModel.list().length, DEMO_LABS.length);
});

test('built frontend is served from the same server, API routes still win', async () => {
  const home = await request(app).get('/');
  assert.equal(home.status, 200);
  assert.match(home.text, /XU EcoLab/);

  const deep = await request(app).get('/some/page');
  assert.equal(deep.status, 200);
  assert.match(deep.text, /XU EcoLab/);

  const health = await request(app).get('/api/health');
  assert.deepEqual(health.body, { status: 'ok' });

  const missing = await request(app).get('/api/nope');
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error, 'Resource not found');
});

test('trusts the Render proxy so rate limits see real visitor IPs', () => {
  assert.equal(app.get('trust proxy'), 1);
});
