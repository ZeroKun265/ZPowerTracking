# PowerTracking

Self-hostable UPS and desktop PC power monitor for **apcupsd**. PowerTracking polls your APC UPS, logs high-resolution telemetry in SQLite, tracks desktop PC uptime using a watt threshold, computes energy & cost analytics, and provides a customizable widget dashboard, history explorer, tabbed reports, and Excel (`.xlsx`) export.

- **Customizable Dashboard** — draggable, resizable widget grid covering Power, Load %, Line & Output Voltage, Battery Capacity %, Runtime Left, Desktop PC Uptime, Today's Energy & Cost, UPS Overview, and multi-series Live Charts.
- **PC Uptime Tracking** — counts active desktop PC time whenever power draw meets or exceeds your configured watt threshold (no alarms).
- **History Explorer** — inspect Raw, Hourly, Daily, Weekly, and Monthly telemetry across Power, Voltage, and Battery views.
- **Reports & Excel Export** — frequency tabs (`Hourly`, `Daily`, `Weekly`, `Monthly`) with a named report list, detail view, temporary "what-if" electricity rate override, and `.xlsx` export of all DB rows for any tier.
- **Docker Ready** — single container with persistent SQLite + config volume.

See [docs/GUIDE.md](docs/GUIDE.md) for a concise walkthrough of features, formulas, and configuration.

---

## Requirements

- **Node.js ≥ 22** (uses built-in `node:sqlite` — no native compilation required)
- **apcupsd** running with NIS enabled (`NETSERVER on`, `NISPORT 3551`), or `apcaccess` on `PATH`
- **Docker + Compose** (for containerized deployment)

---

## Quick Start (Local)

Run all commands from the **project root** (`PowerTracking/`):

```bash
# 1. Install backend dependencies & build frontend
npm ci
cd frontend && npm ci && npm run build && cd ..

# 2. Start backend + built UI on http://localhost:3000
npm start
```

For frontend hot-reload development, run `npm start` in the root and `npm run dev` inside `frontend/` (Vite proxies `/api` and `/ws` to port `3000`).

---

## Docker Setup

```bash
docker compose up -d --build
```

Open **http://localhost:3000**.

- Data (`powertracking.db`, `config.json`, `widgets.json`) is persisted in `./data` mounted to `/app/data`.
- `docker-compose.yml` uses `network_mode: host` so the container reaches your host's `apcupsd` NIS server at `127.0.0.1:3551`.
- To test with a completely clean database, point the volume at an empty directory (or remove `data/powertracking.db*` while stopped).

### Host `apcupsd` Configuration (`/etc/apcupsd/apcupsd.conf`)

Ensure the NIS server lines are enabled:

```text
NETSERVER on
NISPORT 3551
```

Then restart apcupsd: `sudo systemctl restart apcupsd`.

---

## Configuration

All settings are managed in the **Settings** page and saved to `data/config.json`:

| Key | Default | Description |
| --- | --- | --- |
| `apcupsSource` | `auto` | `auto` (NIS → `apcaccess`) \| `nis` \| `apcaccess` |
| `apcupsHost` | `127.0.0.1` | apcupsd host |
| `apcupsPort` | `3551` | apcupsd NIS port |
| `pollIntervalMs` | `1000` | Polling interval in ms (min 200ms) |
| `rawRetentionDays` | `1` | High-res `telemetry_raw` retention (1 / 7 / 30 days; rollups are kept) |
| `compaction` | all `true` | Enable/disable `hourly`, `daily`, `weekly`, `monthly` rollups |
| `electricityPricePerKWh` | `0.3` | Price per kWh for cost calculations |
| `currencySymbol` | `$` | Currency symbol applied across Dashboard, History, Reports, and Excel export |
| `pcActiveThresholdWatts` | `35` | Watts at/above which the desktop PC counts as active for uptime |
| `dashboardLiveWindowMs` | `900000` | Default dashboard rolling chart window (15m) |

---

## API Overview

| Method | Path | Purpose |
| --- | --- | --- |
| GET / POST | `/api/config` | Read or update settings |
| GET / POST | `/api/widgets` | Read or replace dashboard widgets |
| POST | `/api/widgets/reset` | Restore default 10-widget dashboard |
| GET | `/api/ups` | Latest UPS sample + collector status |
| GET | `/api/summary` | Live PC uptime session + today's kWh & cost |
| GET | `/api/telemetry` | Raw or rollup rows (`?tier=&from=&to=&limit=`) |
| GET | `/api/analytics` | Totals + series for History (`?tier=&from=&to=`) |
| GET | `/api/reports` | Named report buckets + open period (`?tier=hourly\|daily\|weekly\|monthly`) |
| GET | `/api/reports/export` | Download `.xlsx` workbook (`?tier=...&price=...`) |
| GET / POST | `/api/control` | Monitoring state / `{ "action": "pause" \| "resume" }` |
| WS | `/ws` | Live `sample`, `collector`, and `config` updates |
