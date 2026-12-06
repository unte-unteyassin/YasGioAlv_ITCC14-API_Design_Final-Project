# XU EcoLab — Backend (Express)

Implements `ITCC14API_YasGioAlv_Final.yaml` exactly: same routes, status codes,
and field names your React (Vite) frontend already expects via
`VITE_API_URL=http://localhost:5000/api`.

## Stack
- **Express** – routing/middleware
- **SQLite** (`better-sqlite3`) – single file, zero setup, no DB server to install/host
- **JWT** (`jsonwebtoken`) + **bcryptjs** – auth and password hashing
- **express-rate-limit** – limits login attempts (429 after too many)
- **swagger-ui-express** – interactive docs at `/api/docs`, built from the root OpenAPI YAML
- **node:test** + **supertest** – automated API tests (`npm test`)
- **Cloudinary** – used only by the **frontend** for photo upload (unsigned
  preset, see root `.env.example`). This backend never calls Cloudinary; it
  just stores whatever `photoUrl` string the client sends with a report.

## Setup
```bash
cd server
npm install
cp .env.example .env     # fill in JWT_SECRET and admin seed credentials
npm run seed:admin        # creates your one admin/lab-technician account
npm run dev                # or: npm start
```
The API will be at `http://localhost:5000/api`, and the interactive docs at
`http://localhost:5000/api/docs`. The base URL matches the frontend's
`VITE_API_URL`. `CORS_ORIGIN` in `.env` should match wherever your
groupmate's Vite dev server runs (default Vite port is `5173`).

Create at least one laboratory before testing report creation:
```
POST /api/laboratories   (as the seeded admin)
{ "laboratoryCode": "ICT-LAB-03", "name": "Computer Lab 3", "building": "ICT Building", "floor": 2 }
```

## Tests
```bash
cd server
npm test
```
Runs every endpoint against an in-memory SQLite database, so your
`database.sqlite` is never touched. Covers auth, validation (400s), ownership
(403), conflicts (409), the status workflow, docs, and the login rate limit.

## Folder structure
```
server/
├── src/
│   ├── server.js            # starts the HTTP server
│   ├── app.js                # express app: middleware + route mounting
│   ├── config/db.js          # SQLite connection + table schema
│   ├── middleware/
│   │   ├── auth.js            # authenticate (JWT) + requireAdmin
│   │   ├── rateLimit.js       # login attempt limiter
│   │   └── errorHandler.js
│   ├── utils/
│   │   ├── jwt.js
│   │   ├── energy.js          # default watts + estimated kWh formula
│   │   └── validators.js
│   ├── models/                # one file per table, raw SQL only
│   │   ├── userModel.js
│   │   ├── laboratoryModel.js
│   │   ├── reportModel.js
│   │   ├── statusUpdateModel.js
│   │   └── wattageModel.js     # per-lab nameplate watts
│   ├── controllers/            # request handling + business rules
│   │   ├── authController.js
│   │   ├── userController.js
│   │   ├── laboratoryController.js
│   │   └── reportController.js
│   ├── routes/                  # just wires paths -> middleware -> controller
│   │   ├── authRoutes.js
│   │   ├── userRoutes.js
│   │   ├── laboratoryRoutes.js
│   │   └── reportRoutes.js
│   └── seedAdmin.js              # one-off script to create the first admin
├── test/api.test.js               # npm test
├── package.json
└── .env.example
```

## Routes implemented
| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | /api/auth/register | public | always creates role `user` |
| POST | /api/auth/login | public | returns JWT + user; 429 after too many attempts |
| GET | /api/users/me | any user | |
| GET | /api/reports | any user | filters: status, wasteType, laboratoryCode, mine, page, limit |
| GET | /api/reports/summary | any user | estimated kWh per lab and per equipment type (verified/resolved only, rejected excluded) |
| POST | /api/reports | any user | starts at status `pending`; needs deviceCount, hoursLeftOn, observedAt; response includes `energyEstimate` |
| GET | /api/reports/:reportId | any user | |
| PUT | /api/reports/:reportId | owner (pending only) or admin | |
| DELETE | /api/reports/:reportId | owner (pending only) or admin | cascades status history |
| PATCH | /api/reports/:reportId/status | admin only | pending→verified→resolved, or pending→rejected; bad status value is 400, wrong order is 409 |
| GET | /api/reports/:reportId/status-updates | any user | history, oldest first |
| GET | /api/laboratories | any user | filter: building |
| POST /PUT /DELETE | /api/laboratories... | admin only | delete blocked (409) while reports reference it |
| GET | /api/laboratories/:code/wattages | any user | watts per device used for that lab's estimates |
| PUT | /api/laboratories/:code/wattages | admin only | set nameplate watts, e.g. `{ "air_conditioner": 1950 }`; `null` resets to the default |

| GET | /api/health | public | liveness check |
| GET | /api/docs | public | Swagger UI |
| GET | /api/openapi.json | public | raw OpenAPI spec |

All error responses share one shape: `{ "error": "...", "details": "..." }`.
Invalid input anywhere (body fields, query filters, a non-numeric `reportId`,
or malformed JSON) returns **400 Validation failed**.

## Upgrading an existing database.sqlite
No action needed. On start, the server detects a database made before the
energy fields existed and upgrades the `reports` table in place, keeping every
report and its history. Old reports get 1 device and 1 hour as placeholders.
