# XU EcoLab: Energy Waste Reporter for Computer Studies Laboratories

**Live application:** https://xu-ecolab.onrender.com
**Interactive API documentation:** https://xu-ecolab.onrender.com/api/docs

ITCC14 API Design Final Project, Xavier University – Ateneo de Cagayan.

## Team
| Member | Role |
|---|---|
| Alverson Adorable | Frontend (React, Vite) |
| Yassin Unte | API backend (Express, authentication, integrations) |
| Gio Duldoco | Database (SQLite schema and data model) |

## Overview
XU EcoLab allows students, instructors and staff to report energy waste in the
Computer Studies laboratories, such as an air conditioner left running or
monitors left on in an empty room. Laboratory technicians (administrators)
review each report and move it through a fixed workflow, recording a note at
every step:

```
pending → verified → resolved
pending → rejected            (for a false or duplicate report)
```

The project supports **UN Sustainable Development Goal 13: Climate Action** by
making avoidable electricity use in the laboratories visible and measurable, so
that it can be acted on.

## Features
- **Energy waste reports** with laboratory, waste type, number of devices,
  hours left on, time observed, description and an optional photo.
- **Estimated energy waste** in kWh for every report (see below).
- **Energy Dashboard** with estimated totals per laboratory and per equipment
  type, counting only reports that a technician has verified.
- **Status workflow** with a full history of status changes and notes.
- **Laboratory management** for administrators, including the rated power
  (nameplate watts) of each laboratory's equipment.
- **Photo evidence** uploaded directly from the browser to Cloudinary.
- **Two-step sign-in** with a 6-digit code sent by email through EmailJS.
- **Xavier University accounts only.**

## User roles
| Role | Who | What they can do |
|---|---|---|
| `user` | Students and faculty who register | Submit reports; view all reports and the dashboard; edit or delete their own reports while still pending |
| `admin` | Laboratory technicians | Everything a user can do, plus change report status, edit or delete any report, and manage laboratories and their rated power |

Public registration always creates a `user` account. The administrator account
is created from the server's environment settings (`ADMIN_SEED_EMAIL`,
`ADMIN_SEED_PASSWORD`), never through the API.

## Sign-in and account rules
Only Xavier University email addresses can register or sign in:
**@my.xu.edu.ph** (students) and **@xu.edu.ph** (faculty, staff and laboratory
technicians). Any other address is refused by both the API and the frontend.

Signing in takes two steps:
1. The user enters their email address and password.
2. If the password is correct, the server emails a **6-digit verification code**,
   which the user enters to finish signing in.

The code expires after 10 minutes, can be used only once, is stored only as a
hash, and is cancelled after 5 incorrect attempts. A new code can be requested
every 60 seconds, up to 3 times per sign-in. Repeated sign-in attempts from the
same address are rate limited (HTTP 429).

The code is sent through the **EmailJS REST API**, called from the server. For
local development, SMTP (for example, Gmail with an app password) can be used
instead; when no email service is configured, the code is printed in the server
console.

## How the energy estimate works
Each report records the **number of devices** left on, the **hours** they were
left on, and **when** the waste was observed. The application then shows an
**estimated** energy waste:

```
estimated kWh = rated watts per device × number of devices × hours ÷ 1000
```

The rated watts come from the device nameplate, entered by an administrator for
each laboratory (Laboratories → Rated power). When no value is entered, a
typical value is used: PC with monitor 150 W, 1 HP air conditioner 900 W, light
or fan 40 W, other equipment 100 W.

This figure is an **estimate, not a meter reading**. The photo is **evidence
only** and is never used to calculate energy.

## Technology
| Layer | Technology |
|---|---|
| Frontend | React 18, Vite 5, React Router (`HashRouter`) |
| Backend | Node.js 22, Express 4 |
| Database | SQLite (`better-sqlite3`) |
| Authentication | JWT, bcrypt password hashing, emailed one-time code |
| API design | OpenAPI 3.0.3, served with Swagger UI at `/api/docs` |
| Third-party APIs | EmailJS (sign-in codes), Cloudinary (report photos) |
| Hosting | Render (free web service, defined in `render.yaml`) |
| Testing | `node:test` and `supertest` |

## Repository contents
| Path | Description |
|---|---|
| `ITCC14API_YasGioAlv_Final.yaml` | OpenAPI 3.0.3 specification (the API design) |
| `server/` | Express + SQLite + JWT backend that implements the specification ([server/README.md](server/README.md)) |
| `src/`, `index.html` | React (Vite) frontend |
| `render.yaml` | Render Blueprint for the public deployment |
| `.env.example` | Frontend environment settings |
| `docs/` | Earlier draft of the specification, kept for reference |

## Running it locally
**Requirement: Node.js 22 (LTS).** Newer major versions, such as Node.js 26, are
not yet supported by `better-sqlite3` and fail to install.

**1. Backend**
```bash
cd server
npm install
cp .env.example .env      # set JWT_SECRET (16+ characters) and the admin account
npm run seed:admin        # creates the first administrator (laboratory technician)
npm run dev               # API at http://localhost:5000/api
```
Interactive API documentation: **http://localhost:5000/api/docs**

Set `SEED_DEMO_LABS=true` in `server/.env` to add the six demo laboratories
(A to F) on startup. Email for the sign-in code is optional locally: with no
email settings, the code is printed in the server terminal. To send real email,
fill in either the `EMAILJS_*` settings or the `SMTP_*` settings in
`server/.env` (see the comments in `server/.env.example`).

**2. Frontend** (in the repository root, in a second terminal)
```bash
cp .env.example .env      # optional: Cloudinary settings for photo upload
npm install
npm run dev               # http://localhost:5173
```
The frontend calls `/api`, which Vite forwards to the backend on port 5000. Set
`VITE_API_URL` only when the API is hosted at a different address.

To enable photo upload, set `VITE_CLOUDINARY_CLOUD_NAME` and
`VITE_CLOUDINARY_UPLOAD_PRESET` (an **unsigned** image upload preset) in `.env`.
Photos are optional; without these settings the upload field is disabled and
reports can still be submitted. Images must be under 10 MB. The Cloudinary API
secret must never be placed in frontend settings.

**Demo mode (no backend).** Set `VITE_USE_MOCK=true` to run the frontend alone
with sample data stored in the browser. No email is sent; the verification code
is shown on the sign-in screen. Demo accounts: `admin@xu.edu.ph` / `admin12345`
and `student@my.xu.edu.ph` / `student12345`.

## Deployment (Render, free tier)
The live site runs at **https://xu-ecolab.onrender.com**. `render.yaml` defines
one free Render web service that builds the frontend and serves it together
with the API from the same address, so no CORS configuration is required.
Sign-in codes are sent through EmailJS because Render's free tier blocks
outbound SMTP.

To deploy a new copy:
1. Create a free EmailJS account (https://www.emailjs.com). Under **Email
   Services**, add a Gmail account. Under **Email Templates**, create a template
   whose **To Email** is `{{to_email}}` and whose subject and body use
   `{{code}}`, `{{to_name}}` and `{{ttl_minutes}}`. Under **Account → Security**,
   turn on **Allow EmailJS API for non-browser applications**.
2. In Cloudinary, create an **unsigned** upload preset for images (optional,
   for photos).
3. On https://render.com, sign in with GitHub, choose **New → Blueprint**, select
   this repository, and fill in `ADMIN_SEED_EMAIL` (an @xu.edu.ph address whose
   inbox you can read, since sign-in requires the emailed code),
   `ADMIN_SEED_PASSWORD`, `EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID`,
   `EMAILJS_PUBLIC_KEY`, `EMAILJS_PRIVATE_KEY`, and optionally
   `VITE_CLOUDINARY_CLOUD_NAME` and `VITE_CLOUDINARY_UPLOAD_PRESET`.
   The Cloudinary values are built into the frontend, so after changing them,
   redeploy the service.
4. Open the `https://….onrender.com` address once the deploy finishes.

**Free tier limitations**
- The service sleeps after 15 minutes without visits; the next visit takes
  about one minute while it starts again.
- There is no persistent disk, so the SQLite database is reset whenever the
  service restarts, sleeps or is redeployed. The administrator account and the
  six demo laboratories are recreated automatically at startup; registered
  users and reports are not.
- EmailJS's free plan sends up to 200 emails per month.

## Tests
```bash
cd server
npm test
```
The 42 automated tests run against an in-memory database and never send real
email. They cover authentication, the two-step sign-in, XU-only accounts,
validation, ownership and administrator permissions, the status workflow, the
energy estimate, rate limiting, the API documentation, and the deployment
start-up data.
