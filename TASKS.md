# TASKS.md — ZPowerTracking

Project status and task checklist. See [README.md](README.md) and [docs/GUIDE.md](docs/GUIDE.md) for setup and usage.

## Phase 0 — Core & Storage
- [x] Node 22+ runtime with built-in `node:sqlite` (WAL mode)
- [x] Config module (`src/config.js`) with defaults, normalization, and persistence in `data/config.json`
- [x] SQLite schema: `telemetry_raw`, `rollup_watermarks`, `rollup_hourly`, `rollup_daily`, `rollup_weekly`, `rollup_monthly`
- [x] Reset/clean database for fresh real-data polling (`zpowertracking.db`, keeping legacy fallback if `powertracking.db` exists)

## Phase 1 — Data Collection (`apcupsd`)
- [x] apcupsd NIS TCP client (`127.0.0.1:3551` configurable) with status parser
- [x] `apcaccess` CLI fallback (`auto` | `nis` | `apcaccess`)
- [x] Watts calculation `(LOADPCT / 100) * NOMPOWER` with direct watt fallback
- [x] Immediate reschedule on Settings changes (`pollIntervalMs`, host, port, source)
- [x] Pause / resume monitoring lifecycle control

## Phase 2 — Compaction, Retention & Analytics
- [x] Riemann-sum kWh calculation over actual sample timestamps with `maxGapMs` downtime cap
- [x] Fix retention pruning so `pruneRetention()` only deletes `telemetry_raw` (preserving long-term rollups)
- [x] Fix weekly bucket repair and closed-bucket boundary integration
- [x] PC uptime detection using `pcActiveThresholdWatts` (active/idle state, live session duration, daily/bucket uptime %)
- [x] Live summary endpoint (`GET /api/summary`) for continuous session & today's energy/cost
- [x] Automatic recomputation of closed rollups covered by raw samples when `pcActiveThresholdWatts` changes

## Phase 3 — Backend API, Reports & Excel Export
- [x] `GET/POST /api/config`, `GET/POST /api/widgets`, `POST /api/widgets/reset`
- [x] `GET /api/ups`, `GET /api/summary`, `GET /api/telemetry`, `GET /api/analytics`
- [x] `GET /api/reports?tier=hourly|daily|weekly|monthly` (finalized DB rows + current open period)
- [x] `GET /api/reports/export?tier=...` Excel (`.xlsx`) workbook generation via `exceljs`
- [x] WebSocket `/ws` broadcasting `sample`, `collector`, and `config` events

## Phase 4 — Frontend UI & Dashboard Rebuild
- [x] Remove all Alarms UI, engine, routes, and config keys
- [x] Redesign UI from translucent glass style to solid dark hardware-telemetry instrument theme
- [x] Rebuild Dashboard grid with `react-grid-layout` + `react-resizable`:
  - [x] Draggable & resizable widgets (Editable / Locked toggle)
  - [x] Widgets for Power, Line/Output Voltage, Battery Capacity %, Runtime Left, PC Uptime, Energy & Cost, UPS Overview, and customizable Live Charts
  - [x] Fix React #185 update loop on widget add/remove and add `ErrorBoundary`
  - [x] Add/Configure widget modal + Reset layout
- [x] History page: Raw + Rollup views, 1h–365d presets + custom range, Power/Voltage/Battery views, configured currency symbol
- [x] Reworked Reports page: top frequency tabs (`Hourly`, `Daily`, `Weekly`, `Monthly`), named report list, side detail panel with kWh/Peak W/Avg W/Uptime/Cost, temporary cost-per-kWh rate override, and `.xlsx` export
- [x] Settings page: full utilization of `currencySymbol`, `electricityPricePerKWh`, `pcActiveThresholdWatts`, `pollIntervalMs`, retention, and compaction toggles

## Phase 5 — Rename, Docs, Docker & Release
- [x] Rename project to `ZPowerTracking` across codebase, package manifests, Docker, and docs
- [x] Short documentation in `docs/GUIDE.md` and updated `README.md` with Docker & local run instructions
- [x] Multi-stage `Dockerfile` and `docker-compose.yml` (`network_mode: host`, `./data:/app/data`)
- [x] Build Docker image (`zpowertracking:latest`) and verify clean-DB container startup & API/UI health
- [x] Commit changes to GitHub (`ZeroKun265/ZPowerTracking`) and publish release

## Future / Nice-to-Have Ideas
- [ ] Optional CSV export alongside `.xlsx`
- [ ] Local timezone selector for daily/hourly report bucket alignment (currently UTC for DB rollups, localized display in UI)
- [ ] Multi-UPS support (multiple `apcupsd` hosts/ports)
- [ ] Systemd service unit template for non-Docker Linux installs
