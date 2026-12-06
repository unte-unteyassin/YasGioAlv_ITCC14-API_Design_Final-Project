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
cp .env.example .env      # set JWT_SECRET (16+ chars) and the admin seed account
npm run seed:admin        # creates the first admin/lab technician
npm run dev               # API at http://localhost:5000/api
```
Interactive API docs: **http://localhost:5000/api/docs**

**2. Frontend** (in the repo root, in a second terminal)
```bash
cp .env.example .env      # VITE_API_URL=http://localhost:5000/api, plus Cloudinary settings for photos
npm install
npm run dev               # http://localhost:5173
```
If `VITE_API_URL` is not set, the frontend runs in a browser-only demo mode
with sample data and no backend.

Routing uses `HashRouter`, so the frontend deploys to any static host without rewrite rules.

## Tests
```bash
cd server
npm test
```
