require('./config/env');
const path = require('node:path');
const express = require('express');
const cors = require('cors');

const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const laboratoryRoutes = require('./routes/laboratoryRoutes');
const reportRoutes = require('./routes/reportRoutes');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();

const origins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',').map((origin) => origin.trim());
app.disable('x-powered-by');
app.use('/api', cors({ origin: origins }));
app.use('/api', express.json({ limit: '32kb' }));

// Quick check the frontend dev (or you, in a browser) can use to confirm the
// API is up before wiring up real calls.
app.get('/api/health', (req, res) => res.status(200).json({ status: 'ok' }));

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/laboratories', laboratoryRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api', notFound);

app.use(express.static(path.resolve(__dirname, '../../dist')));
app.use(notFound);
app.use(errorHandler);

module.exports = app;
