// Sends the one-time sign-in code by email, in the first way that is configured:
//  - EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID and EMAILJS_PUBLIC_KEY set: through
//    the EmailJS REST API, called from this server (works on Render's free tier).
//  - BREVO_API_KEY set: through Brevo's HTTP email API (works on hosts such as
//    Render's free tier, which block outbound SMTP ports).
//  - SMTP_HOST set: through SMTP, for example a Gmail account with an app password.
// When neither is set (local demo, tests) no email is sent: the code is printed
// in the server console instead.
const nodemailer = require('nodemailer');

let transporter;

const useEmailJs = () =>
  Boolean(process.env.EMAILJS_SERVICE_ID && process.env.EMAILJS_TEMPLATE_ID && process.env.EMAILJS_PUBLIC_KEY);
const useBrevo = () => Boolean(process.env.BREVO_API_KEY);
const isConfigured = () => useEmailJs() || useBrevo() || Boolean(process.env.SMTP_HOST);
const provider = () => (useEmailJs() ? 'emailjs' : useBrevo() ? 'brevo' : process.env.SMTP_HOST ? 'smtp' : 'console');

const EMAILJS_URL = 'https://api.emailjs.com/api/v1.0/email/send';

// The EmailJS template decides the email's look. It must use {{to_email}} as its
// "To Email" and can use {{to_name}}, {{code}}, {{ttl_minutes}}, {{subject}} and {{message}}.
async function sendWithEmailJs({ to, name, code, ttlMinutes, subject, text }) {
  const payload = {
    service_id: process.env.EMAILJS_SERVICE_ID,
    template_id: process.env.EMAILJS_TEMPLATE_ID,
    user_id: process.env.EMAILJS_PUBLIC_KEY,
    template_params: { to_email: to, to_name: name, code, ttl_minutes: ttlMinutes, subject, message: text },
  };
  if (process.env.EMAILJS_PRIVATE_KEY) payload.accessToken = process.env.EMAILJS_PRIVATE_KEY;
  const res = await fetch(EMAILJS_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`EmailJS API returned ${res.status}: ${body.slice(0, 300)}`);
  }
}

// "XU EcoLab <someone@gmail.com>" -> { name: 'XU EcoLab', email: 'someone@gmail.com' }
function parseAddress(value) {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(value || '');
  if (m) return { name: m[1].trim() || undefined, email: m[2].trim() };
  return { email: String(value || '').trim() };
}

async function sendWithBrevo({ to, subject, text, html }) {
  const sender = parseAddress(process.env.MAIL_FROM);
  if (!sender.email) throw new Error('MAIL_FROM must be set to the sender address verified in Brevo.');
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': process.env.BREVO_API_KEY,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({ sender, to: [{ email: to }], subject, textContent: text, htmlContent: html }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Brevo email API returned ${res.status}: ${body.slice(0, 300)}`);
  }
}

function getTransporter() {
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT) || 465;
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transporter;
}

// Codes "sent" while SMTP is not configured. Read by the automated tests only.
const devOutbox = [];

async function sendLoginCode({ to, name, code, ttlMinutes }) {
  const subject = `XU EcoLab sign-in code: ${code}`;
  const text = [
    `Good day, ${name}.`,
    '',
    `Your XU EcoLab verification code is ${code}.`,
    `It expires in ${ttlMinutes} minutes and can be used only once.`,
    '',
    'If you did not attempt to sign in, you may disregard this message. Your password was entered correctly, so we recommend that you change it.',
    '',
    'XU EcoLab, Computer Studies Laboratories, Xavier University',
  ].join('\n');
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:auto;color:#1d2a24">
      <h2 style="color:#1f7a55;margin-bottom:4px">XU EcoLab</h2>
      <p>Good day, ${escapeHtml(name)}.</p>
      <p>Use the verification code below to complete your sign-in.</p>
      <p style="font-size:32px;letter-spacing:10px;font-weight:bold;background:#eef7f2;padding:16px;text-align:center;border-radius:8px">${code}</p>
      <p>This code expires in ${ttlMinutes} minutes and can be used only once.</p>
      <p style="color:#5b6b63;font-size:13px">If you did not attempt to sign in, you may disregard this message. Your password was entered correctly, so we recommend that you change it.</p>
    </div>`;

  if (!isConfigured()) {
    devOutbox.push({ to, code, sentAt: Date.now() });
    if (devOutbox.length > 50) devOutbox.shift();
    if (process.env.NODE_ENV !== 'test') {
      console.log(`[mail] Email is not configured. Sign-in code for ${to}: ${code} (valid ${ttlMinutes} min)`);
    }
    return;
  }

  if (useEmailJs()) {
    await sendWithEmailJs({ to, name, code, ttlMinutes, subject, text });
    return;
  }

  if (useBrevo()) {
    await sendWithBrevo({ to, subject, text, html });
    return;
  }

  await getTransporter().sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to,
    subject,
    text,
    html,
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

module.exports = { sendLoginCode, isConfigured, provider, devOutbox, parseAddress };
