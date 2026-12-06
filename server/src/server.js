require('./config/env');

if (!process.env.JWT_SECRET || Buffer.byteLength(process.env.JWT_SECRET) < 32) {
  console.error('Set JWT_SECRET to a random value of at least 32 bytes in server/.env.');
  process.exit(1);
}

const app = require('./app');

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`XU EcoLab API listening on http://localhost:${PORT}/api`);
});
