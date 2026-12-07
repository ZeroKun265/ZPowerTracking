# ZPowerTracking

Self-hostable UPS and desktop PC power monitor for **apcupsd**. ZPowerTracking polls your APC UPS, logs high-resolution telemetry in SQLite, tracks desktop PC uptime using a watt threshold, computes energy & cost analytics, and provides a customizable widget dashboard, history explorer, tabbed reports, and Excel (`.xlsx`) export.

- **Customizable Dashboard** — draggable, resizable widget grid covering Power, Load %, Line & Output Voltage, Battery Capacity %, Runtime Left, Desktop PC Uptime, Today's Energy & Cost, UPS Overview, and multi-series Live Charts.
- **PC Uptime Tracking** — counts active desktop PC time whenever power draw meets or exceeds your configured watt threshold (no alarms).
- **History Explorer** — inspect Raw, Hourly, Daily, Weekly, and Monthly telemetry across Power, Voltage, and Battery views.
- **Reports & Excel Export** — frequency tabs (`Hourly`, `Daily`, `Weekly`, `Monthly`) with a named report list, detail view, temporary "what-if" electricity rate override, and `.xlsx` export of all DB rows for any tier.
- **Docker Ready** — single container with persistent SQLite + config volume.

See [docs/GUIDE.md](docs/GUIDE.md) for a concise reference on measurements, dashboard widgets, and reports.

---

## Prerequisites

- **apcupsd** running on the host with its NIS TCP server enabled (`NETSERVER on`, `NISPORT 3551`), or `apcaccess` available on `PATH` for local runs.
- Either **Docker + Docker Compose** (recommended), or **Node.js ≥ 22** (uses built-in `node:sqlite`, no native compilation required).

### 1. Configure `apcupsd` on the host

Edit `/etc/apcupsd/apcupsd.conf` and ensure the NIS server is enabled:

```text
UPSNAME ups
UPSCABLE usb
UPSTYPE usb
NETSERVER on
NISPORT 3551
```

Restart `apcupsd` and verify it responds:

```bash
sudo systemctl restart apcupsd
apcaccess status
```

---

## How to Run

### Option A — Docker Compose (Recommended)

Run from the repository root (`ZPowerTracking/`):

```bash
git clone https://github.com/ZeroKun265/ZPowerTracking.git
cd ZPowerTracking
docker compose up -d --build
```

Open **http://localhost:3000** in your browser.

- Persistent data (`zpowertracking.db`, `config.json`, `widgets.json`) is stored in `./data` (mounted to `/app/data`).
- [docker-compose.yml](docker-compose.yml) uses `network_mode: host` so the container reads your host's `apcupsd` NIS port (`127.0.0.1:3551`).
- View logs: `docker compose logs -f`
- Stop: `docker compose down`
- Rebuild after pulling updates: `docker compose up -d --build`

To test with a **clean database** without touching `./data`, run a separate container pointing to an empty folder (and a different port if `3000` is in use):

```bash
mkdir -p data-test
docker run -d --name zpowertracking-test --network host \
  -e PORT=3005 -e PT_DATA_DIR=/app/data \
  -v "$(pwd)/data-test:/app/data" \
  zpowertracking:latest
```

---

### Option B — Local Node.js

Run all commands from the **project root** (`ZPowerTracking/`):

```bash
# 1. Install dependencies and build the frontend
npm ci
npm --prefix frontend ci
npm --prefix frontend run build

# 2. Start the server (API + WebSocket + built UI on http://localhost:3000)
npm start
```

Open **http://localhost:3000**.

#### Development mode (hot-reload UI)

In two terminals from the project root:

```bash
# Terminal 1: backend on :3000
npm run dev

# Terminal 2: Vite dev server on :5173 (proxies /api and /ws to :3000)
npm --prefix frontend run dev
```

---

## Configuration

All settings are configurable in the **Settings** tab and persisted in `data/config.json`:

| Key | Default | Description |
| --- | --- | --- |
| `apcupsSource` | `auto` | `auto` (NIS → `apcaccess`) \| `nis` \| `apcaccess` |
| `apcupsHost` | `127.0.0.1` | apcupsd host |
| `apcupsPort` | `3551` | apcupsd NIS port |
| `pollIntervalMs` | `1000` | Polling interval in ms (min 200ms) |
| `rawRetentionDays` | `1` | High-res `telemetry_raw` retention (1 / 7 / 30 days; rollups are preserved) |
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
