# AGENT.md — ZPowerTracking

Persistent project state. Read before continuing a session. Last updated: **2026-12-07**.

## What this is
ZPowerTracking is a self-hostable web app that monitors an APC UPS via `apcupsd`,
stores high-resolution telemetry in SQLite, tracks desktop PC uptime and energy/cost
analytics through configurable rollup tiers, and exposes a customizable dashboard,
history explorer, tabbed reports with temporary cost-rate simulation, and `.xlsx` export.

## Tech stack
- **Runtime**: Node.js (22+). Uses built-in `node:sqlite` (`DatabaseSync`) — no native modules.
- **HTTP API + static serving**: Express + `exceljs` for `.xlsx` export.
- **Live updates**: WebSocket via `ws`.
- **Storage**: SQLite, **WAL mode**, at `data/zpowertracking.db` (falls back to `data/powertracking.db` if present).
  Tables: `telemetry_raw`, `rollup_watermarks`, `rollup_hourly`, `rollup_daily`, `rollup_weekly`, `rollup_monthly`.
- **Frontend**: React 18 + Vite + Tailwind CSS (solid dark hardware-telemetry UI).
  - Charts: Chart.js via `react-chartjs-2`.
  - Draggable/resizable widget grid: `react-grid-layout` + `react-resizable`.
  - Icons: `lucide-react`. Dates: `date-fns`.

## Architecture
```
apcupsd (NIS :3551 / apcaccess CLI)
        │
        ▼
   collector.js   — parses apcupsd output, computes watts, inserts raw samples @pollInterval
        │
        ▼
   database.js    — SQLite (WAL): raw inserts, closed-bucket compaction, raw-only retention prune
        │
   analytics.js   — Riemann-sum kWh (gap-capped), cost, PC-on uptime threshold, live session summary
        │
        ▼
   server.js      — Express REST API + Excel export + WebSocket, serves built frontend
        │
        ▼
   frontend/      — React SPA (Dashboard / History / Reports / Settings)
```

## Key formulas
- **Real-time watts**: `watts = (LOADPCT/100) * NOMPOWER` (falls back to direct watt fields; `NOMPOWER` default 900W when missing).
- **Energy per bucket (Riemann sum)**: `E_kWh = Σ_i P_i · Δt_i / 3.6e9`, capping single gaps at `max(pollIntervalMs * 15, 60s)`.
- **Cost**: `cost = E_kWh * electricityPricePerKWh` (formatted with `currencySymbol`).
- **PC-on time**: an interval `[t_i, t_{i+1}]` counts toward PC uptime if `P_i >= pcActiveThresholdWatts` (default **35W**).

## Status
See `TASKS.md` for the complete checklist.
