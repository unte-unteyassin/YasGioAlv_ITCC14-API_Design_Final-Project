# XU EcoLab: Energy waste reporter for Computer Studies Laboratories

**Team Members:**
* Yassin Unte
* Alverson Adorable
* Gio Duldoco

XU EcoLab lets students, instructors and staff report energy waste in the
Computer Studies laboratories (an AC left running, monitors left on, and so on).
Lab technicians (admins) manage the laboratory list and move each report from
**pending → verified → resolved** (or **pending → rejected** for a false report),
leaving a note at every step.

### Who can sign in
Only Xavier University accounts can register or sign in:
**@my.xu.edu.ph** (students) and **@xu.edu.ph** (faculty, staff and laboratory
technicians). Any other email address is refused, by both the API and the
frontend.

Signing in takes two steps. After the correct password, the server emails a
**6-digit verification code**; the user enters it to finish signing in. The
code expires in 10 minutes, works only once, is stored only as a hash, and is
cancelled after 5 wrong tries. A new code can be requested every 60 seconds
(up to 3 times).

### How the energy estimate works
Each report records the **number of devices** left on, the **hours** they were
left on, and **when** it was seen. The app then shows an **estimated** energy
waste:

```
estimated kWh = rated watts per device × number of devices × hours ÷ 1000
```

The rated watts come from the device nameplate, entered by an admin for each
laboratory (Laboratories → Rated power). When none is entered, a typical value
is used (PC + monitor 150 W, 1 HP aircon 900 W, light or fan 40 W, other 100 W).
This is an **estimate, not a meter reading**. The photo is **evidence only**;
it is never used to calculate energy. The **Energy Dashboard** totals the
estimate per laboratory and per equipment type, counting only reports a
technician has verified.

## What's in this repo
| Path | What it is |
|---|---|
| `ITCC14API_YasGioAlv_Final.yaml` | OpenAPI 3.0.3 spec (the API design) |
| `server/` | Express + SQLite + JWT backend that implements the spec ([server/README.md](server/README.md)) |
| `src/`, `index.html` | React (Vite) frontend |
| `docs/` | Earlier draft of the spec, kept for reference |

## Running it locally
**1. Backend** (needs Node.js 18+)
```bash
cd server
npm install
cp .env.example .env      # set JWT_SECRET (16+ chars), the admin seed account, and SMTP (optional)
npm run seed:admin        # creates the first admin/lab technician
npm run dev               # API at http://localhost:5000/api
```
Interactive API docs: **http://localhost:5000/api/docs**

**Sending the sign-in code by email.** Fill in the `SMTP_*` settings in
`server/.env`. With Gmail: turn on 2-Step Verification for the sending account,
create an App Password at https://myaccount.google.com/apppasswords, then set
`SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER=<that gmail address>`
and `SMTP_PASS=<the 16-letter app password, no spaces>`. Restart the server.
If `SMTP_HOST` is left empty, no email is sent and the code is **printed in the
server terminal** instead, which is enough for a local demo.

**2. Frontend** (in the repo root, in a second terminal)
```bash
cp .env.example .env      # VITE_API_URL=http://localhost:5000/api, plus Cloudinary settings for photos
npm install
npm run dev               # http://localhost:5173
```
If `VITE_API_URL` is not set, the frontend uses `/api` (proxied locally to port 5000).
Set `VITE_USE_MOCK=true` explicitly to use browser-only demo mode
with sample data and no backend. In demo mode no email is sent: the
verification code is shown on the sign-in screen. Demo accounts:
`admin@xu.edu.ph` / `admin12345` and `student@my.xu.edu.ph` / `student12345`.

Routing uses `HashRouter`, so the frontend deploys to any static host without rewrite rules.

## Deploying it publicly (free, on Render)
`render.yaml` sets up one free Render web service that builds the frontend and
serves it together with the API from the same URL (so no CORS setup is needed).
Sign-in codes are emailed through the **EmailJS** REST API, called from the
server, because Render's free tier blocks outbound SMTP.

1. Create a free EmailJS account (https://www.emailjs.com). Under **Email Services**
   add your Gmail account. Under **Email Templates** create a template whose
   **To Email** is `{{to_email}}` and whose subject and body use `{{code}}`,
   `{{to_name}}` and `{{ttl_minutes}}`. Under **Account → Security** turn on
   **Allow EmailJS API for non-browser applications**.
2. On https://render.com sign in with GitHub, then **New → Blueprint**, pick this
   repository, and fill in `ADMIN_SEED_EMAIL` (an @xu.edu.ph address),
   `ADMIN_SEED_PASSWORD`, `EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID`,
   `EMAILJS_PUBLIC_KEY` and `EMAILJS_PRIVATE_KEY` (Account → General).
3. For optional photo uploads, set `VITE_CLOUDINARY_CLOUD_NAME` and
   `VITE_CLOUDINARY_UPLOAD_PRESET` (an unsigned image preset) in the Render
   service's Environment settings before building. Save and rebuild/redeploy;
   Vite embeds these values at build time. Never use the Cloudinary API secret
   in frontend variables. Reports can be submitted without photos.
4. Open the `https://xu-ecolab-….onrender.com` link when the deploy finishes.

Free tier limits: EmailJS sends 200 emails a month. The Render service sleeps after 15 minutes without visits (the next
visit takes about a minute), and it has no persistent disk, so the SQLite
database starts empty after every restart, sleep or redeploy. The admin account
and the six demo laboratories are recreated automatically at startup;
registered users and reports are not.

## Tests
```bash
cd server
npm test
```
