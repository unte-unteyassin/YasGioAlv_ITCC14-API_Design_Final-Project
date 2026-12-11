require('dotenv').config();

// Fail fast: without a secret, every login would crash with a 500.
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
  console.error('JWT_SECRET is missing or too short (min 16 characters). Set it in server/.env before starting the API.');
  process.exit(1);
}

const app = require('./app');
const { bootstrap } = require('./bootstrap');
const mailer = require('./utils/mailer');

bootstrap();
if (!mailer.isConfigured()) {
  console.log('[mail] No BREVO_API_KEY or SMTP_HOST set: sign-in codes will be printed in this console instead of emailed.');
}

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`XU EcoLab API listening on http://localhost:${PORT}/api`);
  console.log(`API docs at http://localhost:${PORT}/api/docs`);
});
