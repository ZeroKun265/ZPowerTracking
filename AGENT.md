# AGENT.md — PowerTracking

Persistent project state. Read before continuing a session. Last updated: **2026-12-07**.

## What this is
PowerTracking is a clean, self-hostable web app that monitors an APC UPS via
`apcupsd`, stores high-resolution telemetry, computes energy / cost / uptime
analytics through configurable rollup tiers, and exposes a fully UI-configurable
dashboard, history explorer, and reports.

## Tech stack
- **Runtime**: Node.js (20+). Uses the **built-in `node:sqlite`** (`DatabaseSync`) —
  no native modules, no `node-gyp` build step.
- **HTTP API + static serving**: Express.
- **Live updates**: WebSocket via the `ws` package.
- **Storage**: SQLite, **WAL mode**, single file at `data/powertracking.db`.
  Tables: `config`, `telemetry_raw`, and per-tier rollup tables
  (`rollup_hourly`, `rollup_daily`, `rollup_weekly`, `rollup_monthly`).
- **Frontend**: React 18 + Vite + Tailwind CSS.
  - Charts: Chart.js via `react-chartjs-2`.
  - Draggable/resizable widget grid: `react-grid-layout`.
  - Icons: `lucide-react`. Dates: `date-fns`.

## Architecture
```
apcupsd (NIS :3551 / apcaccess CLI)
        │
        ▼
   collector.js   — parses apcupsd output, computes watts, inserts raw samples @pollInterval
        │
        ▼
   database.js    — SQLite (WAL): raw inserts, compaction/rollup, retention prune
        │
   analytics.js   — Riemann-sum kWh, cost, PC-on threshold, events per bucket
        │
        ▼
   server.js      — Express REST API + WebSocket, serves built frontend
        │
        ▼
   frontend/      — React SPA (Dashboard / History / Reports + Settings)
```

### apcupsd connection
- **Primary**: NIS TCP server at configurable host:port (default `127.0.0.1:3551`).
  Raw `apcupsd` status text is fetched and parsed.
- **Fallback**: `apcaccess <host>` CLI subprocess (works with stock apcupsd installs
  and inside Docker). Configurable host/port.
- Collector retries on disconnect without crashing. A monitoring toggle pauses/resumes
  polling while the web server keeps running.

## Key formulas
- **Real-time watts**: `watts = (LOADPCT/100) * NOMPOWER` (falls back to direct wattage
  if a field is reported; `NOMPOWER` default 900W when missing).
- **Energy per bucket (Riemann sum)**: `E_kWh = Σ_i P_i · Δt_i / 3.6e6`, where `P_i` is
  watts at sample i and `Δt_i` is seconds to the next sample. Uses **actual sample
  timestamps**, so polling jitter/pauses never skew totals.
- **Cost**: `cost = E_kWh * electricityPricePerKWh` (currency symbol is display-only).
- **PC-on time**: an interval `[t_i, t_{i+1}]` counts toward PC-on if `P_i >=
  pcActiveThresholdWatts` (default **35W**). Total on-duration and active % per bucket.

## Database schema (summary)
- `config(key TEXT PK, value TEXT)` — JSON blob of all UI-configurable settings.
- `telemetry_raw(id, ts REAL, loadpct, nominalpower, watts, linev, outputv, battv,
  linefreq, bcharge, timeleft, tonbatt, cumonbatt, status, interm, lastxfer, numxfers,
  model, upsname, source)` — `ts` indexed.
- `rollup_<tier>(id, bucket_start REAL, duration_s, energy_kwh, cost, avg_load_w,
  avg_load_pct, peak_load_w, min_linev, max_linev, avg_battv, pc_on_s, onbatt_events,
  onbatt_duration_s)` — `(tier, bucket_start)` unique + indexed on bucket.

## Config keys (persisted, seeded on first boot)
`apcupsHost`, `apcupsPort`, `useApccessFallback`, `pollIntervalMs` (default 1000),
`rawRetentionDays` (24h/7d/30d etc.), `compaction: {hourly, daily, weekly, monthly}`,
`electricityPricePerKWh`, `currencySymbol` (default `$`), `pcActiveThresholdWatts` (35),
`dashboardLiveWindowMs`, `monitoring` `{running: bool}`.

## Status
See `TASKS.md` for the phased checklist.
