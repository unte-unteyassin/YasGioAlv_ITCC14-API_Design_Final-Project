# XU EcoLab: Backend (Express)

Implements `ITCC14API_YasGioAlv_Final.yaml`: the same routes, status codes and
field names that the React (Vite) frontend uses. In production the same server
also serves the built frontend, so the live site
(https://xu-ecolab.onrender.com) and its API (`/api`) share one address.

Requires **Node.js 22**. Newer major versions, such as Node.js 26, are not yet
supported by `better-sqlite3`.

## Stack
- **Express** – routing/middleware
- **SQLite** (`better-sqlite3`) – single file, zero setup, no DB server to install/host
- **JWT** (`jsonwebtoken`) + **bcryptjs** – auth and password hashing
- **express-rate-limit** – limits login, code and resend attempts (429 after too many)
- **EmailJS REST API** – emails the 6-digit sign-in code (used on Render, where SMTP is blocked)
- **nodemailer** – alternative SMTP delivery for local use (e.g. Gmail with an app password)
- **swagger-ui-express** – interactive docs at `/api/docs`, built from the root OpenAPI YAML
- **node:test** + **supertest** – automated API tests (`npm test`)
- **Cloudinary** – used only by the **frontend** for photo upload (unsigned
  preset, see root `.env.example`). This backend never calls Cloudinary; it
  just stores whatever `photoUrl` string the client sends with a report.

## Setup
```bash
cd server
npm install
cp .env.example .env     # fill in JWT_SECRET, the admin seed account, and EMAILJS_* or SMTP_* (optional)
npm run seed:admin       # creates the administrator (laboratory technician) account
npm run dev              # or: npm start
```
The API will be at `http://localhost:5000/api`, and the interactive docs at
`http://localhost:5000/api/docs`. The base URL matches the frontend's
`VITE_API_URL`. `CORS_ORIGIN` in `.env` must match the address of the Vite
development server (default port `5173`).

At every start the server also runs `src/bootstrap.js`, which creates the
administrator from `ADMIN_SEED_EMAIL` / `ADMIN_SEED_PASSWORD` if it does not
exist and, when `SEED_DEMO_LABS=true`, adds the six demo laboratories (A to F)
if no laboratory exists yet. This is what restores the starting data on
Render's free tier, where the database is reset on every restart.

### Two-step sign-in
1. `POST /api/auth/login` with email + password. If correct, a 6-digit code is
   emailed and the response holds a `challengeId` (no token yet).
2. `POST /api/auth/verify-code` with `{ "challengeId": "...", "code": "123456" }`
   returns `{ token, user }`.

`POST /api/auth/resend-code` with `{ "challengeId": "..." }` emails a fresh code.
Codes last 10 minutes, are stored as an HMAC hash, work once, and lock after
5 wrong attempts; resend is allowed every 60 s, 3 times per sign-in (all
configurable in `.env`).

**How the code is sent.** The first configured option is used:
1. **EmailJS** – set `EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID`,
   `EMAILJS_PUBLIC_KEY` and `EMAILJS_PRIVATE_KEY`. The template's To Email must
   be `{{to_email}}`; it can use `{{code}}`, `{{to_name}}` and `{{ttl_minutes}}`.
   In EmailJS, turn on Account → Security → *Allow EmailJS API for non-browser
   applications*.
2. **SMTP** (local use only) – for Gmail, set `SMTP_HOST=smtp.gmail.com`,
   `SMTP_PORT=465`, `SMTP_USER` to the Gmail address and `SMTP_PASS` to an App
   Password (https://myaccount.google.com/apppasswords, requires 2-Step
   Verification).
3. **Console** – with neither configured, no email is sent and the code is
   printed in the server console.

If an email service is configured but the email cannot be sent, login returns
**503** and no code is kept.

Only `@my.xu.edu.ph` and `@xu.edu.ph` addresses can register or sign in, and
`ADMIN_SEED_EMAIL` must be one of them too. Accounts created earlier with any
other domain can no longer sign in; register again with an XU address.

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
Runs 42 tests against an in-memory SQLite database, so `database.sqlite` is
never touched. They cover authentication, validation (400), ownership (403),
conflicts (409), the status workflow, the energy estimate and summary, the API
documentation, XU-only emails, the emailed sign-in code (expiry, single use,
lockout, resend, EmailJS delivery), the login rate limit, and the deployment
set-up (start-up data, serving the built frontend). Tests never send real email.

## Folder structure
```
server/
├── src/
│   ├── server.js            # starts the HTTP server
│   ├── app.js                # express app: middleware + route mounting
│   ├── bootstrap.js          # start-up data: admin account + demo laboratories
│   ├── config/
│   │   ├── db.js              # SQLite connection + table schema
│   │   └── env.js             # loads server/.env
│   ├── middleware/
│   │   ├── auth.js            # authenticate (JWT) + requireAdmin
│   │   ├── rateLimit.js       # login and verification-code limiters
│   │   └── errorHandler.js
│   ├── utils/
│   │   ├── jwt.js
│   │   ├── energy.js          # default watts + estimated kWh formula
│   │   ├── loginCode.js       # 6-digit code: generate, hash, compare, mask email
│   │   ├── mailer.js          # sends the code via EmailJS or SMTP (or logs it)
│   │   └── validators.js
│   ├── models/                # one file per table, raw SQL only
│   │   ├── userModel.js
│   │   ├── loginChallengeModel.js  # pending sign-in codes (hashed)
│   │   ├── laboratoryModel.js
│   │   ├── reportModel.js
│   │   ├── statusUpdateModel.js
│   │   └── wattageModel.js     # per-lab nameplate watts
│   ├── controllers/            # request handling + business rules
│   │   ├── authController.js   # register, login, verify-code, resend-code
│   │   ├── userController.js
│   │   ├── laboratoryController.js
│   │   └── reportController.js
│   ├── routes/                  # just wires paths -> middleware -> controller
│   │   ├── authRoutes.js
│   │   ├── userRoutes.js
│   │   ├── laboratoryRoutes.js
│   │   └── reportRoutes.js
│   └── seedAdmin.js              # one-off script to create the first admin
├── test/
│   ├── api.test.js             # API behaviour (npm test)
│   └── deploy.test.js          # EmailJS, start-up data, serving the frontend
├── package.json
└── .env.example
```

## Routes implemented
| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | /api/auth/register | public | always creates role `user`; only @my.xu.edu.ph / @xu.edu.ph |
| POST | /api/auth/login | public | step 1: checks password, emails a 6-digit code, returns `challengeId`; XU emails only; 429 after too many attempts |
| POST | /api/auth/verify-code | public | step 2: `challengeId` + `code` → JWT + user |
| POST | /api/auth/resend-code | public | new code for the same sign-in (60 s cooldown, max 3) |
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
