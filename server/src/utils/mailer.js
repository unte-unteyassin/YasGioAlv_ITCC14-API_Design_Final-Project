// Sends the one-time sign-in code by email through SMTP (for example a Gmail
// account with an app password). When SMTP_HOST is not set (local demo, tests)
// no email is sent: the code is printed in the server console instead.
const nodemailer = require('nodemailer');

let transporter;

const isConfigured = () => Boolean(process.env.SMTP_HOST);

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
      console.log(`[mail] SMTP is not configured. Sign-in code for ${to}: ${code} (valid ${ttlMinutes} min)`);
    }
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

module.exports = { sendLoginCode, isConfigured, devOutbox };
