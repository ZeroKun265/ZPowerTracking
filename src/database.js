import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig } from './config.js';
import { aggregateSamples } from './analytics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

export const TIER_ORDER = ['hourly', 'daily', 'weekly', 'monthly'];
export const TIERS = TIER_ORDER;

let db = null;

/** Open (creating if needed) the SQLite database in WAL mode. */
export function openDb(dataDir = path.join(ROOT, 'data')) {
  if (db) return db;
  fs.mkdirSync(dataDir, { recursive: true });
  const preferred = path.join(dataDir, 'zpowertracking.db');
  const legacy = path.join(dataDir, 'powertracking.db');
  const file = !fs.existsSync(preferred) && fs.existsSync(legacy) ? legacy : preferred;
  db = new DatabaseSync(file, { mode: 'c' });
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  migrate();
  repairLegacyRollups();
  return db;
}

export function getDb() {
  if (!db) openDb();
  return db;
}

function migrate() {
  const d = getDb();
  d.exec(`
    CREATE TABLE IF NOT EXISTS telemetry_raw (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      ts           REAL NOT NULL,
      loadpct      REAL,
      nominalpower REAL,
      watts        REAL,
      linev        REAL,
      outputv      REAL,
      battv        REAL,
      linefreq     REAL,
      bcharge      REAL,
      timeleft     REAL,
      tonbatt      REAL,
      cumonbatt    REAL,
      status       TEXT,
      interm       REAL,
      lastxfer     TEXT,
      numxfers     INTEGER,
      model        TEXT,
      upsname      TEXT,
      source       TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_raw_ts ON telemetry_raw (ts);

    CREATE TABLE IF NOT EXISTS rollup_watermarks (
      tier TEXT PRIMARY KEY,
      ts   REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rollup_hourly (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      tier                TEXT NOT NULL,
      bucket_start        REAL NOT NULL,
      duration_s          REAL NOT NULL,
      energy_kwh          REAL NOT NULL,
      avg_load_w          REAL,
      avg_load_pct        REAL,
      peak_load_w         REAL,
      min_linev           REAL,
      max_linev           REAL,
      avg_battv           REAL,
      pc_on_s             REAL DEFAULT 0,
      onbatt_events       INTEGER DEFAULT 0,
      onbatt_duration_s   REAL DEFAULT 0,
      UNIQUE (tier, bucket_start)
    );
    CREATE INDEX IF NOT EXISTS idx_rollup_hourly_ts ON rollup_hourly (bucket_start);

    CREATE TABLE IF NOT EXISTS rollup_daily (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      tier                TEXT NOT NULL,
      bucket_start        REAL NOT NULL,
      duration_s          REAL NOT NULL,
      energy_kwh          REAL NOT NULL,
      avg_load_w          REAL,
      avg_load_pct        REAL,
      peak_load_w         REAL,
      min_linev           REAL,
      max_linev           REAL,
      avg_battv           REAL,
      pc_on_s             REAL DEFAULT 0,
      onbatt_events       INTEGER DEFAULT 0,
      onbatt_duration_s   REAL DEFAULT 0,
      UNIQUE (tier, bucket_start)
    );
    CREATE INDEX IF NOT EXISTS idx_rollup_daily_ts ON rollup_daily (bucket_start);

    CREATE TABLE IF NOT EXISTS rollup_weekly (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      tier                TEXT NOT NULL,
      bucket_start        REAL NOT NULL,
      duration_s          REAL NOT NULL,
      energy_kwh          REAL NOT NULL,
      avg_load_w          REAL,
      avg_load_pct        REAL,
      peak_load_w         REAL,
      min_linev           REAL,
      max_linev           REAL,
      avg_battv           REAL,
      pc_on_s             REAL DEFAULT 0,
      onbatt_events       INTEGER DEFAULT 0,
      onbatt_duration_s   REAL DEFAULT 0,
      UNIQUE (tier, bucket_start)
    );
    CREATE INDEX IF NOT EXISTS idx_rollup_weekly_ts ON rollup_weekly (bucket_start);

    CREATE TABLE IF NOT EXISTS rollup_monthly (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      tier                TEXT NOT NULL,
      bucket_start        REAL NOT NULL,
      duration_s          REAL NOT NULL,
      energy_kwh          REAL NOT NULL,
      avg_load_w          REAL,
      avg_load_pct        REAL,
      peak_load_w         REAL,
      min_linev           REAL,
      max_linev           REAL,
      avg_battv           REAL,
      pc_on_s             REAL DEFAULT 0,
      onbatt_events       INTEGER DEFAULT 0,
      onbatt_duration_s   REAL DEFAULT 0,
      UNIQUE (tier, bucket_start)
    );
    CREATE INDEX IF NOT EXISTS idx_rollup_monthly_ts ON rollup_monthly (bucket_start);
  `);
}

/** Clean up legacy corrupt weekly rollup rows (e.g. 25200s buckets) if present. */
function repairLegacyRollups() {
  const d = getDb();
  try {
    const bad = d.prepare('SELECT COUNT(*) AS n FROM rollup_weekly WHERE duration_s < 86400').get();
    if (bad && bad.n > 0) {
      d.exec('DELETE FROM rollup_weekly WHERE duration_s < 86400;');
      d.prepare('DELETE FROM rollup_watermarks WHERE tier = ?').run('weekly');
    }
  } catch {}
}

// ---------------------------------------------------------------------------
// Raw insertion
// ---------------------------------------------------------------------------

/**
 * Bulk-insert raw telemetry samples.
 * @param {Array<object>} samples
 */
export function insertRaw(samples) {
  const d = getDb();
  if (!samples || samples.length === 0) return 0;
  const ins = d.prepare(`
    INSERT INTO telemetry_raw (
      ts, loadpct, nominalpower, watts, linev, outputv, battv, linefreq,
      bcharge, timeleft, tonbatt, cumonbatt, status, interm, lastxfer,
      numxfers, model, upsname, source
    ) VALUES (
      @ts, @loadpct, @nominalpower, @watts, @linev, @outputv, @battv, @linefreq,
      @bcharge, @timeleft, @tonbatt, @cumonbatt, @status, @interm, @lastxfer,
      @numxfers, @model, @upsname, @source
    );
  `);
  const tx = d.transaction?.((arr) => {
    for (const s of arr) ins.run(s);
  });
  if (tx) {
    tx(samples);
  } else {
    d.exec('BEGIN');
    try { for (const s of samples) ins.run(s); } finally { d.exec('COMMIT'); }
  }
  return samples.length;
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export function latestSample() {
  return getDb().prepare('SELECT * FROM telemetry_raw ORDER BY ts DESC LIMIT 1').get();
}

export function rawCount() {
  return getDb().prepare('SELECT COUNT(*) AS n FROM telemetry_raw').get().n;
}

export function minRawTs() {
  const row = getDb().prepare('SELECT MIN(ts) AS m FROM telemetry_raw').get();
  return row?.m ?? null;
}

export function maxRawTs() {
  const row = getDb().prepare('SELECT MAX(ts) AS m FROM telemetry_raw').get();
  return row?.m ?? null;
}

/** Raw samples within [from, to], ordered ascending by ts. */
export function getRawSamples({ from, to, limit = 50000, latest = false } = {}) {
  const d = getDb();
  let q = 'SELECT * FROM telemetry_raw WHERE 1=1';
  const params = [];
  if (from !== undefined && from !== null) {
    q += ' AND ts >= ?';
    params.push(from);
  }
  if (to !== undefined && to !== null) {
    q += ' AND ts <= ?';
    params.push(to);
  }
  q += latest ? ' ORDER BY ts DESC LIMIT ?' : ' ORDER BY ts ASC LIMIT ?';
  params.push(limit);
  const rows = d.prepare(q).all(...params);
  return latest ? rows.reverse() : rows;
}

/** Rollup series for a tier within [from, to]. cost = energy_kwh * price. */
export function getRollupSeries(tier, { from, to, price = 0 } = {}) {
  if (!TIER_ORDER.includes(tier)) throw new Error(`Invalid tier: ${tier}`);
  const table = `rollup_${tier}`;
  const d = getDb();
  let q = `SELECT *, energy_kwh * ? AS cost FROM ${table} WHERE tier = ?`;
  const params = [Number(price) || 0, tier];
  if (from !== undefined && from !== null) {
    q += ' AND bucket_start >= ?';
    params.push(from);
  }
  if (to !== undefined && to !== null) {
    q += ' AND bucket_start <= ?';
    params.push(to);
  }
  q += ' ORDER BY bucket_start ASC';
  return d.prepare(q).all(...params);
}

// ---------------------------------------------------------------------------
// Compaction / rollup
// ---------------------------------------------------------------------------

function getWatermark(tier) {
  const row = getDb().prepare('SELECT ts FROM rollup_watermarks WHERE tier = ?').get(tier);
  return row ? row.ts : null;
}

function setWatermark(tier, ts) {
  getDb()
    .prepare(
      `INSERT INTO rollup_watermarks (tier, ts) VALUES (?, ?)
       ON CONFLICT(tier) DO UPDATE SET ts = excluded.ts`,
    )
    .run(tier, ts);
}

const HOUR = 3600_000;
const DAY = 24 * HOUR;

/** Start of the bucket (ms, UTC) containing `ts` for the given tier. */
export function bucketStartMs(tier, ts) {
  const dt = new Date(ts);
  switch (tier) {
    case 'hourly':
      return Math.floor(ts / HOUR) * HOUR;
    case 'daily':
      return Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
    case 'weekly': {
      const day = (dt.getUTCDay() + 6) % 7; // Mon=0
      const atMidnight = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
      return atMidnight - day * DAY;
    }
    case 'monthly':
      return Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), 1);
    default:
      return Math.floor(ts / HOUR) * HOUR;
  }
}

export function bucketEndMs(tier, start) {
  const dt = new Date(start);
  switch (tier) {
    case 'hourly':
      return start + HOUR;
    case 'daily':
      return new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate() + 1)).getTime();
    case 'weekly':
      return start + 7 * DAY;
    case 'monthly': {
      let y = dt.getUTCFullYear();
      let m = dt.getUTCMonth() + 1;
      if (m === 12) { y += 1; m = 0; }
      return Date.UTC(y, m, 1);
    }
    default:
      return start + HOUR;
  }
}

function compactTier(d, tier, startTs, now, threshold, maxGapMs) {
  const selectRows = d.prepare(
    'SELECT * FROM telemetry_raw WHERE ts >= ? AND ts < ? ORDER BY ts ASC',
  );
  const selectNextTs = d.prepare(
    'SELECT ts FROM telemetry_raw WHERE ts >= ? ORDER BY ts ASC LIMIT 1',
  );
  const upsert = d.prepare(`
    INSERT INTO rollup_${tier} (
      tier, bucket_start, duration_s, energy_kwh, avg_load_w, avg_load_pct,
      peak_load_w, min_linev, max_linev, avg_battv, pc_on_s,
      onbatt_events, onbatt_duration_s
    ) VALUES (
      @tier, @bucket_start, @duration_s, @energy_kwh, @avg_load_w, @avg_load_pct,
      @peak_load_w, @min_linev, @max_linev, @avg_battv, @pc_on_s,
      @onbatt_events, @onbatt_duration_s
    )
    ON CONFLICT(tier, bucket_start) DO UPDATE SET
      duration_s = excluded.duration_s,
      energy_kwh = excluded.energy_kwh,
      avg_load_w = excluded.avg_load_w,
      avg_load_pct = excluded.avg_load_pct,
      peak_load_w = excluded.peak_load_w,
      min_linev = excluded.min_linev,
      max_linev = excluded.max_linev,
      avg_battv = excluded.avg_battv,
      pc_on_s = excluded.pc_on_s,
      onbatt_events = excluded.onbatt_events,
      onbatt_duration_s = excluded.onbatt_duration_s;
  `);

  let bStart = startTs;
  let count = 0;

  while (bStart < now) {
    const bEnd = bucketEndMs(tier, bStart);
    if (bEnd > now) break; // only finalize closed buckets

    const rows = selectRows.all(bStart, bEnd);
    const nextRow = selectNextTs.get(bEnd);
    const agg = aggregateSamples(rows, bEnd, threshold, {
      maxGapMs,
      nextTsAfterEnd: nextRow?.ts ?? null,
    });

    upsert.run({
      tier,
      bucket_start: bStart,
      duration_s: (bEnd - bStart) / 1000,
      energy_kwh: agg.energy_kwh,
      avg_load_w: agg.avg_load_w ?? 0,
      avg_load_pct: agg.avg_load_pct,
      peak_load_w: agg.peak_load_w,
      min_linev: agg.min_linev,
      max_linev: agg.max_linev,
      avg_battv: agg.avg_battv,
      pc_on_s: agg.pc_on_s,
      onbatt_events: agg.onbatt_events,
      onbatt_duration_s: agg.onbatt_duration_s,
    });

    count++;
    bStart = bEnd;
    setWatermark(tier, bEnd);
  }

  return count;
}

/**
 * Roll up raw samples into all enabled tiers. Each tier processes only its
 * fully-closed buckets. Energy uses a left-endpoint Riemann sum over actual
 * sample timestamps.
 */
export function runCompaction(now = Date.now(), cfg = getConfig()) {
  const enabled = TIER_ORDER.filter((t) => cfg.compaction?.[t] !== false);
  const threshold = cfg.pcActiveThresholdWatts ?? 35;
  const maxGapMs = Math.max((cfg.pollIntervalMs || 2000) * 15, 60_000);
  const d = getDb();
  const earliest = minRawTs();
  const processed = {};
  if (earliest == null) return processed;

  d.exec('BEGIN');
  try {
    for (const tier of enabled) {
      let watermark = getWatermark(tier);
      if (watermark == null) {
        watermark = bucketStartMs(tier, earliest);
      }
      const n = compactTier(d, tier, watermark, now, threshold, maxGapMs);
      if (n > 0) processed[tier] = n;
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch {}
    throw err;
  }

  processed.earliest = earliest;
  return processed;
}

/**
 * Recompute closed rollup buckets still covered by telemetry_raw
 * (e.g. after pcActiveThresholdWatts changes in Settings).
 */
export function recomputeRollupsFromRaw(now = Date.now(), cfg = getConfig()) {
  const enabled = TIER_ORDER.filter((t) => cfg.compaction?.[t] !== false);
  const threshold = cfg.pcActiveThresholdWatts ?? 35;
  const maxGapMs = Math.max((cfg.pollIntervalMs || 2000) * 15, 60_000);
  const d = getDb();
  const earliest = minRawTs();
  if (earliest == null) return {};

  const processed = {};
  d.exec('BEGIN');
  try {
    for (const tier of enabled) {
      const start = bucketStartMs(tier, earliest);
      const n = compactTier(d, tier, start, now, threshold, maxGapMs);
      if (n > 0) processed[tier] = n;
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch {}
    throw err;
  }
  return processed;
}

/**
 * Prune ONLY raw high-resolution rows older than the configured retention window.
 * Rollup tables (hourly/daily/weekly/monthly) are preserved across retention windows.
 */
export function pruneRetention(retentionDays, now = Date.now()) {
  const d = getDb();
  const days = Math.max(1, Number(retentionDays) || 1);
  const cutoff = now - days * 24 * 3600_000;
  const result = d.prepare('DELETE FROM telemetry_raw WHERE ts < ?').run(cutoff);
  return { deletedRaw: Number(result?.changes ?? 0) };
}
