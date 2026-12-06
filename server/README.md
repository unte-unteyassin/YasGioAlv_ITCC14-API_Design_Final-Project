# XU EcoLab backend

Express serves the XU EcoLab API at `http://localhost:5000/api`. Node's built-in SQLite driver automatically initializes the tables in `server/database.sqlite`. Set `DB_PATH` to use another file. The schema is compatible with the SQLite database from the original project.

See the [project setup](../README.md) for environment variables, admin setup, and starting both apps. For the API alone, install the server dependencies, configure `server/.env`, then run `npm.cmd --prefix server start` from the project root. Check [http://localhost:5000/api/health](http://localhost:5000/api/health) for `{"status":"ok"}`.

The Vite development and preview servers proxy `/api` to port 5000. For a separately hosted frontend, set `VITE_API_URL` to the API's full URL ending in `/api` and add the frontend origin to the backend's comma-separated `CORS_ORIGIN` setting. The backend stores the optional photo URL supplied by the frontend.

Use the [OpenAPI 1.1.1 project contract](../ITCC14API_YasGioAlv_Final.yaml). The YAML under `docs/` is the earlier class draft.

## API routes

Paths below are relative to `/api`. Send a login token in `Authorization: Bearer <token>` for protected routes.

| Method | Path | Access |
| --- | --- | --- |
| GET | `/health` | Public |
| POST | `/auth/register` | Public, creates a regular user |
| POST | `/auth/login` | Public, returns a token and public profile |
| GET | `/users/me` | Signed-in user |
| GET | `/reports` | Signed-in user, with filters and pagination |
| POST | `/reports` | Signed-in user |
| GET | `/reports/:reportId` | Signed-in user |
| PUT | `/reports/:reportId` | Report owner while pending |
| DELETE | `/reports/:reportId` | Admin or report owner while pending |
| PATCH | `/reports/:reportId/status` | Admin |
| GET | `/reports/:reportId/status-updates` | Signed-in user |
| GET | `/laboratories` | Signed-in user, with optional building filter |
| POST | `/laboratories` | Admin |
| GET | `/laboratories/:laboratoryCode` | Signed-in user |
| PUT | `/laboratories/:laboratoryCode` | Admin |
| DELETE | `/laboratories/:laboratoryCode` | Admin |

## Report workflow

An admin creates a lab before users can report waste there. Reports begin as `pending`. An admin advances a report to `verified` and then `resolved`, with a 3–300 character note at each step. Targets other than `verified` or `resolved` return HTTP 400. A valid target that cannot be reached from the current status returns HTTP 409. The status update and its history entry commit together. Deleting a report removes its history. Deleting a lab referenced by any report returns HTTP 409.

Run the API integration test with `npm.cmd --prefix server test`. It uses a temporary HTTP listener and an in-memory SQLite database.
