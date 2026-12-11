require('./config/env');
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yaml');

const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const laboratoryRoutes = require('./routes/laboratoryRoutes');
const reportRoutes = require('./routes/reportRoutes');
const { notFound, errorHandler } = require('./middleware/errorHandler');

// The OpenAPI spec at the repo root is the single source of truth for the docs.
const SPEC_PATH = path.join(__dirname, '..', '..', 'ITCC14API_YasGioAlv_Final.yaml');
const openApiSpec = YAML.parse(fs.readFileSync(SPEC_PATH, 'utf8'));

// Only the listed origins may call the API from a browser. Comma-separate to
// allow more than one, e.g. CORS_ORIGIN=http://localhost:5173,https://my.site
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const app = express();
app.disable('x-powered-by');

// On a host such as Render the app sits behind a proxy. Trust its
// X-Forwarded-For header so the login rate limit counts each visitor's real IP
// instead of treating everyone as the proxy. Render sets RENDER=true itself.
if (process.env.TRUST_PROXY || process.env.RENDER) {
  app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
}

app.use(cors({ origin: allowedOrigins }));
app.use(express.json({ limit: '100kb' }));

// Quick check the frontend dev (or you, in a browser) can use to confirm the
// API is up before wiring up real calls.
app.get('/api/health', (req, res) => res.status(200).json({ status: 'ok' }));

// Interactive API docs (Swagger UI) and the raw spec.
app.get('/api/openapi.json', (req, res) => res.status(200).json(openApiSpec));
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec, { customSiteTitle: 'XU EcoLab API Docs' }));

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/laboratories', laboratoryRoutes);
app.use('/api/reports', reportRoutes);

// In production the built React frontend (npm run build -> dist/) is served by
// this same server, so the site and the API share one URL and need no CORS.
const DIST_PATH = process.env.FRONTEND_DIST || path.join(__dirname, '..', '..', 'dist');
if (fs.existsSync(path.join(DIST_PATH, 'index.html'))) {
  app.use(express.static(DIST_PATH));
  // The frontend uses hash routes (/#/reports), so every other non-API GET
  // just needs index.html.
  app.get(/^\/(?!api(\/|$)).*/, (req, res) => res.sendFile(path.join(DIST_PATH, 'index.html')));
}

app.use(notFound);
app.use(errorHandler);

module.exports = app;
