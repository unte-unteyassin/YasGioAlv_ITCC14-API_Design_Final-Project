# XU EcoLab

XU EcoLab (LabWatch XU) tracks energy waste in computer laboratories at Xavier University. Students and staff submit reports, and laboratory technicians verify and resolve them with a recorded note.

Team members — Yassin Unte, Alverson Adorable, and Gio Duldoco.

## Run locally on Windows

Install Node.js 22.13 or later. Open PowerShell in this project folder.

```powershell
npm.cmd ci
npm.cmd install --prefix server
Copy-Item server/.env.example server/.env
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

Paste the printed value into `JWT_SECRET` in `server/.env` and set `ADMIN_SEED_EMAIL` and `ADMIN_SEED_PASSWORD` to the lab technician's login credentials. Use an email that isn't already registered as a regular user.

Start the backend in the first terminal.

```powershell
npm.cmd --prefix server run seed:admin
npm.cmd --prefix server run dev
```

Start the frontend in a second terminal from the same folder.

```powershell
npm.cmd run dev
```

Open [http://localhost:5173](http://localhost:5173). Sign in as the lab technician and add a laboratory on the **Laboratories** page. Register a regular account to submit a report. Then sign in as the technician to verify and resolve it.

The frontend uses the live API by default. Cloudinary photos are optional. Copy the root `.env.example` to `.env` and enter the Cloudinary cloud name and unsigned upload preset to enable photo uploads. To open the local-data demo, set `VITE_USE_MOCK=true` in that same root file and restart Vite.

To serve the built frontend from Express, run `npm.cmd run build`, start the backend, and open [http://localhost:5000](http://localhost:5000).

See [Backend setup and endpoints](server/README.md) and the [OpenAPI contract](ITCC14API_YasGioAlv_Final.yaml).
