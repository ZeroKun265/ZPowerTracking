# ZPowerTracking Guide

A short reference covering how ZPowerTracking measures power, uptime, reports, and exports.

## 1. How Measurements Work
- **Real-time Watts**: Computed from `(LOADPCT / 100) * NOMPOWER` reported by `apcupsd` (falling back to direct wattage fields if `LOADPCT` is absent, or `900W` default if `NOMPOWER` is unreported).
- **Energy (kWh)**: Calculated via left-endpoint Riemann sum over actual sample timestamps (`Σ P_i * Δt_i / 3.6e9`), capping single gaps at `max(pollIntervalMs * 15, 60s)` so collector pauses never add phantom usage.
- **Desktop PC Uptime**: Any interval where `watts >= pcActiveThresholdWatts` counts toward PC uptime.
  - **Session**: Continuous active duration walking backward from the latest reading.
  - **Today / Report Periods**: Total active seconds and active percentage across the period.
- **Data Retention & Rollups**:
  - `telemetry_raw` stores every sample and is pruned after `rawRetentionDays`.
  - `rollup_hourly`, `rollup_daily`, `rollup_weekly`, and `rollup_monthly` finalize closed UTC buckets every 15 seconds and are **preserved** even after raw samples are pruned.

## 2. Dashboard
- **Drag & Drop / Resize**: Widgets are editable by default — drag any widget by its header grip or resize from the bottom-right corner. Toggle **Editable / Layout locked** in the toolbar to freeze the layout.
- **Widgets**:
  - **Stat Card / Radial Gauge**: Display any UPS metric (Power Draw, UPS Load %, Line Voltage, Output Voltage, Battery Voltage, Line Frequency, Battery Capacity %, Runtime Left, Time on Battery, Internal Temp).
  - **Live Chart**: Plot 1 or 2 metrics simultaneously over the selected rolling window (`1m`, `5m`, `15m`, `1h`).
  - **PC Uptime**: Live `ON` / `IDLE` indicator vs your watt threshold, current session, and today's total uptime.
  - **Energy & Cost**: Today's kWh, cost in your configured currency, average watts, and peak watts.
  - **UPS Overview**: Status (`ONLINE`, `ONBATT`), UPS model, battery capacity %, runtime, and voltages.

## 3. Reports & Excel Export
- Switch between **Hourly**, **Daily**, **Weekly**, and **Monthly** tabs at the top of the **Reports** page.
- Click any named period in the left list to inspect **Energy (kWh)**, **Peak Power (W)**, **Average Power (W)**, **PC Uptime**, **Cost**, **Line Voltage range**, and **On-Battery events**.
- **Temporary Cost Override**: Enter a test rate in the *Temporary cost override* field to preview what a period would cost at another electricity price without altering your saved Settings.
- **Excel Export**: Click **Export <Tier> (.xlsx)** to download an Excel spreadsheet containing every finalized database row for the selected frequency tier.

## 4. Clean Docker Test on Another PC
1. Clone the repository and start with an empty `./data` directory (or mount a fresh host directory to `/app/data`):
   ```bash
   docker compose up -d --build
   ```
2. On first boot with an empty `/app/data`, ZPowerTracking creates a fresh `zpowertracking.db`, default `config.json`, and default `widgets.json`, and immediately begins polling `apcupsd` on `127.0.0.1:3551`.
3. Adjust your currency symbol, electricity price per kWh, and PC-on watt threshold under **Settings**.
