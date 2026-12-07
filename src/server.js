import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import ExcelJS from 'exceljs';
import { loadConfig, getConfig, updateConfig, setConfigPath } from './config.js';
import {
  openDb, latestSample, rawCount, getRawSamples,
  getRollupSeries, runCompaction, recomputeRollupsFromRaw, pruneRetention,
  bucketStartMs, bucketEndMs, TIER_ORDER,
} from './database.js';
import {
  startCollect, stopCollect, rescheduleCollect, getStatus as collectorStatus, getLatest,
} from './collector.js';
import {
  aggregateSamples, sumRollupRows, computeLiveSummary, formatDuration, activePct, round4,
} from './analytics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.PT_DATA_DIR ? path.resolve(process.env.PT_DATA_DIR) : path.join(ROOT, 'data');
const WIDGETS_PATH = path.join(DATA_DIR, 'widgets.json');

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------
setConfigPath(path.join(DATA_DIR, 'config.json'));
loadConfig();
const PORT = process.env.PORT ? Number(process.env.PORT) : (getConfig().httpPort || 3000);
openDb(DATA_DIR);

export function defaultWidgets() {
  return [
    { id: 'w-pc-uptime', type: 'pc_uptime', title: 'Desktop PC Uptime', x: 0, y: 0, w: 3, h: 3 },
    { id: 'w-energy-today', type: 'energy_cost', title: "Today's Energy & Cost", x: 3, y: 0, w: 3, h: 3 },
    { id: 'w-ups-health', type: 'ups_health', title: 'UPS Overview', x: 6, y: 0, w: 3, h: 3 },
    { id: 'w-watts', type: 'stat', title: 'Power Draw', metric: 'watts', x: 9, y: 0, w: 3, h: 3 },
    { id: 'w-load-gauge', type: 'gauge', title: 'Load %', metric: 'loadpct', x: 0, y: 3, w: 3, h: 3 },
    { id: 'w-batt-gauge', type: 'gauge', title: 'Battery Capacity', metric: 'bcharge', x: 3, y: 3, w: 3, h: 3 },
    { id: 'w-linev-gauge', type: 'gauge', title: 'Line Voltage', metric: 'linev', x: 6, y: 3, w: 3, h: 3 },
    { id: 'w-outputv-stat', type: 'stat', title: 'Output Voltage', metric: 'outputv', x: 9, y: 3, w: 3, h: 3 },
    { id: 'w-chart-power', type: 'chart', title: 'Power & Load', x: 0, y: 6, w: 6, h: 4, series: ['watts', 'loadpct'] },
    { id: 'w-chart-voltage', type: 'chart', title: 'Line & Output Voltage', x: 6, y: 6, w: 6, h: 4, series: ['linev', 'outputv'] },
  ];
}

function sanitizeWidgets(list) {
  if (!Array.isArray(list)) return defaultWidgets();
  const out = [];
  let cursorY = 0;
  for (const raw of list) {
    if (!raw || typeof raw !== 'object' || !raw.id || !raw.type) continue;
    const w = Math.max(2, Math.min(12, Math.round(Number(raw.w) || 3)));
    const h = Math.max(2, Math.min(12, Math.round(Number(raw.h) || 3)));
    const x = Number.isFinite(Number(raw.x)) ? Math.max(0, Math.min(12 - w, Math.round(Number(raw.x)))) : 0;
    const y = Number.isFinite(Number(raw.y)) ? Math.max(0, Math.round(Number(raw.y))) : cursorY;
    cursorY = Math.max(cursorY, y + h);
    out.push({ ...raw, x, y, w, h });
  }
  return out;
}

let widgets = [];
widgets = loadWidgets();

function loadWidgets() {
  try {
    if (fs.existsSync(WIDGETS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(WIDGETS_PATH, 'utf8'));
      const clean = sanitizeWidgets(parsed);
      if (clean.length > 0) return clean;
    }
  } catch (e) {
    console.warn('[server] could not read widgets.json:', e.message);
  }
  const defs = defaultWidgets();
  saveWidgets(defs);
  return defs;
}

function saveWidgets(list) {
  const clean = sanitizeWidgets(list);
  widgets = clean;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(WIDGETS_PATH, JSON.stringify(clean, null, 2));
  return widgets;
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------
const app = express();
app.use(express.json({ limit: '1mb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

// Config
app.get('/api/config', (_req, res) => {
  const cfg = getConfig();
  res.json({ ...cfg, widgets });
});

app.post('/api/config', async (req, res) => {
  const prev = getConfig();
  const patch = req.body || {};
  const mutable = [
    'apcupsSource', 'apcupsHost', 'apcupsPort', 'pollIntervalMs',
    'rawRetentionDays', 'compaction', 'electricityPricePerKWh',
    'currencySymbol', 'pcActiveThresholdWatts', 'dashboardLiveWindowMs',
    'widgets',
  ];
  const patch2 = {};
  for (const k of mutable) if (patch[k] !== undefined) patch2[k] = patch[k];
  const updated = await updateConfig(patch2);
  if (Array.isArray(patch2.widgets)) saveWidgets(patch2.widgets);

  // Immediately apply collector timing/connection changes if running.
  const collectorChanged =
    updated.pollIntervalMs !== prev.pollIntervalMs ||
    updated.apcupsHost !== prev.apcupsHost ||
    updated.apcupsPort !== prev.apcupsPort ||
    updated.apcupsSource !== prev.apcupsSource;
  if (collectorChanged) {
    rescheduleCollect();
    broadcast({ type: 'collector', status: collectorStatus() });
  }

  // Recompute closed rollups from raw data if PC-on threshold changed.
  if (updated.pcActiveThresholdWatts !== prev.pcActiveThresholdWatts) {
    try {
      recomputeRollupsFromRaw(Date.now(), updated);
    } catch (e) {
      console.warn('[server] rollup recompute failed:', e.message);
    }
  }

  broadcast({ type: 'config', config: updated });
  res.json({ ...updated, widgets });
});

// Widgets
app.get('/api/widgets', (_req, res) => res.json(widgets));
app.post('/api/widgets', (req, res) => {
  const list = req.body;
  if (!Array.isArray(list)) return res.status(400).json({ error: 'widgets must be an array' });
  res.json(saveWidgets(list));
});

app.post('/api/widgets/reset', (_req, res) => {
  res.json(saveWidgets(defaultWidgets()));
});

app.post('/api/widgets/upsert', (req, res) => {
  const w = req.body;
  if (!w || !w.id) return res.status(400).json({ error: 'widget id required' });
  const idx = widgets.findIndex((x) => x.id === w.id);
  const next = idx >= 0
    ? widgets.map((x, i) => (i === idx ? w : x))
    : [...widgets, w];
  res.json(saveWidgets(next));
});

app.post('/api/widgets/remove', (req, res) => {
  const { id } = req.body || {};
  if (!id) return res.status(400).json({ error: 'id required' });
  res.json(saveWidgets(widgets.filter((x) => x.id !== id)));
});

// Live UPS snapshot
app.get('/api/ups', (_req, res) => {
  const row = latestSample();
  const col = collectorStatus();
  res.json({
    row,
    collector: {
      running: col.running,
      reads: col.stats.reads,
      errors: col.stats.errors,
      lastReadAt: col.stats.lastReadAt,
      lastErrorAt: col.stats.lastErrorAt,
      lastError: col.stats.lastError,
    },
  });
});

// Live PC uptime + today's energy & cost summary (uses pcActiveThresholdWatts & currencySymbol)
app.get('/api/summary', (_req, res) => {
  const cfg = getConfig();
  const now = Date.now();
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  const todayStartMs = d.getTime();
  // Fetch back to 48h ago so an active session started yesterday is measured continuously.
  const lookbackStart = Math.min(todayStartMs, now - 48 * 3600_000);
  const samples = getRawSamples({ from: lookbackStart, to: now, limit: 250000 });
  const maxGapMs = Math.max((cfg.pollIntervalMs || 2000) * 15, 60_000);

  const summary = computeLiveSummary(samples, {
    now,
    threshold: cfg.pcActiveThresholdWatts ?? 35,
    price: cfg.electricityPricePerKWh || 0,
    todayStartMs,
    maxGapMs,
  });

  res.json({
    ...summary,
    currencySymbol: cfg.currencySymbol || '$',
    electricityPricePerKWh: cfg.electricityPricePerKWh ?? 0.3,
  });
});

// Telemetry: raw or rollup series
app.get('/api/telemetry', (req, res) => {
  const { tier = 'raw', from, to, limit } = req.query;
  const f = from !== undefined ? Number(from) : undefined;
  const t = to !== undefined ? Number(to) : undefined;
  if (tier === 'raw') {
    const rows = getRawSamples({ from: f, to: t, limit: Number(limit) || 50000, latest: true });
    return res.json({ tier, count: rows.length, rows });
  }
  if (!TIER_ORDER.includes(tier)) return res.status(400).json({ error: 'invalid tier' });
  const price = getConfig().electricityPricePerKWh || 0;
  const rows = getRollupSeries(tier, { from: f, to: t, price });
  return res.json({ tier, count: rows.length, rows });
});

// Analytics: totals + series for a tier/window (used by History & Reports)
app.get('/api/analytics', (req, res) => {
  const { tier = 'raw', from, to } = req.query;
  const f = from !== undefined ? Number(from) : undefined;
  const t = to !== undefined ? Number(to) : undefined;
  const cfg = getConfig();
  const now = Date.now();
  const maxGapMs = Math.max((cfg.pollIntervalMs || 2000) * 15, 60_000);

  if (tier === 'raw') {
    const startMs = f ?? now - 3600_000;
    const endMs = t ?? now;
    const samples = getRawSamples({ from: startMs, to: endMs, limit: 200000, latest: true });
    if (samples.length === 0) {
      return res.json({ tier, from: startMs, to: endMs, series: [], totals: emptyTotals() });
    }
    const windowEnd = t ?? samples[samples.length - 1].ts;
    const agg = aggregateSamples(samples, windowEnd, cfg.pcActiveThresholdWatts ?? 35, { maxGapMs });
    const windowS = Math.max(0, (windowEnd - (f ?? samples[0].ts)) / 1000);
    const totals = {
      ...agg,
      cost: round4(agg.energy_kwh * (cfg.electricityPricePerKWh || 0)),
      pc_active_pct: activePct(agg.pc_on_s, windowS),
    };
    return res.json({
      tier,
      from: f ?? samples[0].ts,
      to: windowEnd,
      series: samples.map((s) => ({
        ts: s.ts,
        watts: s.watts,
        loadpct: s.loadpct,
        linev: s.linev,
        outputv: s.outputv,
        battv: s.battv,
        bcharge: s.bcharge,
        timeleft: s.timeleft,
        linefreq: s.linefreq,
      })),
      totals,
    });
  }

  if (!TIER_ORDER.includes(tier)) return res.status(400).json({ error: 'invalid tier' });
  const price = cfg.electricityPricePerKWh || 0;
  const defaultFrom = now - periodMs(tier);
  const startMs = f ?? defaultFrom;
  const endMs = t ?? now;
  const rows = getRollupSeries(tier, { from: startMs, to: endMs, price });
  const totals = sumRollupRows(rows);
  const windowS = Math.max(0, (endMs - startMs) / 1000);
  totals.pc_active_pct = activePct(totals.pc_on_s, windowS);
  return res.json({
    tier,
    from: startMs,
    to: endMs,
    series: rows.map((r) => ({
      ts: r.bucket_start,
      energy_kwh: r.energy_kwh,
      cost: r.cost,
      avg_load_w: r.avg_load_w,
      peak_load_w: r.peak_load_w,
      pc_on_s: r.pc_on_s,
      avg_load_pct: r.avg_load_pct,
      min_linev: r.min_linev,
      max_linev: r.max_linev,
    })),
    totals,
  });
});

function formatReportPeriodName(tier, startMs, endMs) {
  const d = new Date(startMs);
  const pad = (n) => String(n).padStart(2, '0');
  const y = d.getUTCFullYear();
  const m = pad(d.getUTCMonth() + 1);
  const day = pad(d.getUTCDate());
  switch (tier) {
    case 'hourly': {
      const hh = pad(d.getUTCHours());
      const endH = pad(new Date(endMs).getUTCHours());
      return `${y}-${m}-${day} ${hh}:00–${endH}:00 UTC`;
    }
    case 'daily':
      return `${y}-${m}-${day}`;
    case 'weekly': {
      const endD = new Date(endMs - 1);
      return `${y}-${m}-${day} to ${endD.getUTCFullYear()}-${pad(endD.getUTCMonth() + 1)}-${pad(endD.getUTCDate())}`;
    }
    case 'monthly':
      return d.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    default:
      return `${y}-${m}-${day}`;
  }
}

function buildReportRows(tier, price) {
  const rows = getRollupSeries(tier, { price });
  return rows
    .map((r) => {
      const bucket_end = bucketEndMs(tier, r.bucket_start);
      return {
        ...r,
        bucket_end,
        name: formatReportPeriodName(tier, r.bucket_start, bucket_end),
        pc_active_pct: activePct(r.pc_on_s, r.duration_s),
        in_progress: false,
      };
    })
    .sort((a, b) => b.bucket_start - a.bucket_start);
}

// Reports: list all buckets in DB for a frequency tier (+ optional current in-progress bucket)
app.get('/api/reports', (req, res) => {
  const tier = String(req.query.tier || 'daily');
  if (!TIER_ORDER.includes(tier)) return res.status(400).json({ error: 'invalid tier' });
  const cfg = getConfig();
  const price = cfg.electricityPricePerKWh || 0;
  const reports = buildReportRows(tier, price);

  // Compute current open (in-progress) bucket from raw samples if available
  const now = Date.now();
  const curStart = bucketStartMs(tier, now);
  const curEnd = bucketEndMs(tier, curStart);
  const maxGapMs = Math.max((cfg.pollIntervalMs || 2000) * 15, 60_000);
  const curSamples = getRawSamples({ from: curStart, to: now, limit: 250000 });
  let current = null;
  if (curSamples.length > 0) {
    const agg = aggregateSamples(curSamples, now, cfg.pcActiveThresholdWatts ?? 35, { maxGapMs });
    const elapsedS = Math.max(0, (now - curStart) / 1000);
    current = {
      tier,
      bucket_start: curStart,
      bucket_end: curEnd,
      name: formatReportPeriodName(tier, curStart, curEnd),
      duration_s: Math.round(elapsedS),
      energy_kwh: agg.energy_kwh,
      cost: round4(agg.energy_kwh * price),
      avg_load_w: agg.avg_load_w,
      avg_load_pct: agg.avg_load_pct,
      peak_load_w: agg.peak_load_w,
      min_linev: agg.min_linev,
      max_linev: agg.max_linev,
      avg_battv: agg.avg_battv,
      pc_on_s: agg.pc_on_s,
      pc_active_pct: activePct(agg.pc_on_s, elapsedS),
      onbatt_events: agg.onbatt_events,
      onbatt_duration_s: agg.onbatt_duration_s,
      in_progress: true,
    };
  }

  res.json({
    tier,
    pricePerKWh: price,
    currencySymbol: cfg.currencySymbol || '$',
    compactionEnabled: cfg.compaction?.[tier] !== false,
    reports,
    current,
  });
});

// Excel export (.xlsx) for all DB rows in a frequency tier
app.get('/api/reports/export', async (req, res) => {
  const tier = String(req.query.tier || 'monthly');
  if (!TIER_ORDER.includes(tier)) return res.status(400).json({ error: 'invalid tier' });
  const cfg = getConfig();
  const qPrice = req.query.price !== undefined ? Number(req.query.price) : NaN;
  const price = Number.isFinite(qPrice) && qPrice >= 0 ? qPrice : (cfg.electricityPricePerKWh || 0);
  const currency = cfg.currencySymbol || '$';
  const rows = buildReportRows(tier, price);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'ZPowerTracking';
  wb.created = new Date();
  const sheetName = `${tier.charAt(0).toUpperCase() + tier.slice(1)} Reports`;
  const ws = wb.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: 1 }] });

  ws.columns = [
    { header: 'Period', key: 'name', width: 28 },
    { header: 'Start (UTC)', key: 'start_iso', width: 24 },
    { header: 'End (UTC)', key: 'end_iso', width: 24 },
    { header: 'Duration (s)', key: 'duration_s', width: 14 },
    { header: 'Energy (kWh)', key: 'energy_kwh', width: 15 },
    { header: `Cost (${currency})`, key: 'cost', width: 14 },
    { header: `Rate (${currency}/kWh)`, key: 'rate', width: 15 },
    { header: 'Avg Power (W)', key: 'avg_load_w', width: 15 },
    { header: 'Avg Load (%)', key: 'avg_load_pct', width: 14 },
    { header: 'Peak Power (W)', key: 'peak_load_w', width: 15 },
    { header: 'PC Uptime (s)', key: 'pc_on_s', width: 14 },
    { header: 'PC Uptime', key: 'pc_on_fmt', width: 16 },
    { header: 'PC Active (%)', key: 'pc_active_pct', width: 14 },
    { header: 'Min Line V', key: 'min_linev', width: 12 },
    { header: 'Max Line V', key: 'max_linev', width: 12 },
    { header: 'Avg Batt V', key: 'avg_battv', width: 12 },
    { header: 'On-Battery Events', key: 'onbatt_events', width: 18 },
    { header: 'On-Battery Duration (s)', key: 'onbatt_duration_s', width: 22 },
  ];

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFE5EAF3' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B2230' } };

  for (const r of rows) {
    ws.addRow({
      name: r.name,
      start_iso: new Date(r.bucket_start).toISOString(),
      end_iso: new Date(r.bucket_end).toISOString(),
      duration_s: r.duration_s,
      energy_kwh: r.energy_kwh,
      cost: round4(r.energy_kwh * price),
      rate: price,
      avg_load_w: r.avg_load_w,
      avg_load_pct: r.avg_load_pct,
      peak_load_w: r.peak_load_w,
      pc_on_s: r.pc_on_s,
      pc_on_fmt: formatDuration(r.pc_on_s),
      pc_active_pct: r.pc_active_pct,
      min_linev: r.min_linev,
      max_linev: r.max_linev,
      avg_battv: r.avg_battv,
      onbatt_events: r.onbatt_events,
      onbatt_duration_s: r.onbatt_duration_s,
    });
  }

  ws.getColumn('energy_kwh').numFmt = '0.000';
  ws.getColumn('cost').numFmt = '0.00';
  ws.getColumn('rate').numFmt = '0.000';
  ws.getColumn('avg_load_w').numFmt = '0.0';
  ws.getColumn('avg_load_pct').numFmt = '0.0';
  ws.getColumn('peak_load_w').numFmt = '0.0';

  const dateTag = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="zpowertracking-${tier}-${dateTag}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
});

// Collector control
app.get('/api/control', (_req, res) => res.json(collectorStatus()));
app.post('/api/control', (req, res) => {
  const { action } = req.body || {};
  if (action === 'pause') {
    stopCollect();
    const status = collectorStatus();
    broadcast({ type: 'collector', status });
    res.json(status);
  } else if (action === 'resume' || action === 'start') {
    startCollect(handleSample);
    const status = collectorStatus();
    broadcast({ type: 'collector', status });
    res.json(status);
  } else {
    res.status(400).json({ error: 'action must be "pause", "resume", or "start"' });
  }
});

// System status
app.get('/api/status', (_req, res) => {
  res.json({
    rawSamples: rawCount(),
    latestSample: latestSample(),
    collector: collectorStatus(),
    now: Date.now(),
  });
});

function handleSample(sample) {
  broadcast({ type: 'sample', sample });
  broadcast({ type: 'collector', status: collectorStatus() });
}

// ---------------------------------------------------------------------------
// Background jobs: compaction + retention
// ---------------------------------------------------------------------------
function tick() {
  try {
    const processed = runCompaction();
    if (process.env.PT_LOG_RETRIES && Object.keys(processed).length) {
      console.debug('[scheduler] compaction:', processed);
    }
  } catch (e) {
    console.error('[scheduler] compaction failed:', e.message);
  }
}

function pruneTick() {
  try {
    const { deletedRaw } = pruneRetention(getConfig().rawRetentionDays ?? 1);
    if (deletedRaw) console.info('[scheduler] pruned', deletedRaw, 'raw rows');
  } catch (e) {
    console.error('[scheduler] prune failed:', e.message);
  }
}

// ---------------------------------------------------------------------------
// Helpers / static
// ---------------------------------------------------------------------------
function periodMs(tier) {
  switch (tier) {
    case 'hourly': return 24 * 3600_000;
    case 'daily': return 7 * 24 * 3600_000;
    case 'weekly': return 8 * 7 * 24 * 3600_000;
    case 'monthly': return 180 * 24 * 3600_000;
    default: return 3600_000;
  }
}

function emptyTotals() {
  return {
    energy_kwh: 0, cost: 0, pc_on_s: 0, pc_active_pct: 0,
    avg_load_w: null, peak_load_w: null, min_linev: null, max_linev: null,
    onbatt_events: 0, onbatt_duration_s: 0,
  };
}

function broadcast(msg) {
  const data = JSON.stringify(msg);
  for (const client of wss.clients) {
    if (client.readyState === 1 /* OPEN */) {
      try { client.send(data); } catch {}
    }
  }
}

// Serve built frontend if present; otherwise a minimal API-only fallback.
const distDir = path.join(ROOT, 'frontend', 'dist');
try {
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path === '/ws') return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
    console.log('[server] serving frontend from', distDir);
  } else {
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path === '/ws') return next();
      res.type('text').send('ZPowerTracking API is running. Build the frontend (npm --prefix frontend run build) to see the UI.');
    });
  }
} catch {}

wss.on('connection', (ws) => {
  const last = getLatest() || latestSample();
  if (last) { try { ws.send(JSON.stringify({ type: 'sample', sample: last })); } catch {} }
  try { ws.send(JSON.stringify({ type: 'collector', status: collectorStatus() })); } catch {}
});

server.listen(PORT, () => {
  console.log(`\n⚡ ZPowerTracking API listening on http://localhost:${PORT}`);
  tick();
  setInterval(tick, 15_000);
  setInterval(pruneTick, 60_000);
  if (getConfig().monitoring?.running) {
    console.log('[server] starting apcupsd collector...');
    startCollect(handleSample);
  }
});

process.on('SIGINT', () => { stopCollect(); process.exit(0); });
process.on('SIGTERM', () => { stopCollect(); process.exit(0); });
