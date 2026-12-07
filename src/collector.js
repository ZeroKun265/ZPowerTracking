import net from 'node:net';
import { spawn } from 'node:child_process';
import { getConfig } from './config.js';
import { insertRaw } from './database.js';

const DEFAULT_NOMPOWER = 900; // Watts, used when NOMPOWER is missing/unreported

/**
 * Parse raw apcupsd NIS / apcaccess text output into a normalized sample.
 * Input: a string block like "KEY    :  value  unit\n...".
 * Returns null if nothing useful was found.
 */
export function parseStatus(text, source = null) {
  const fields = {};
  const lines = String(text).split(/\r?\n/);
  for (const line of lines) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (!key) continue;
    const numMatch = val.match(/-?\d+(\.\d+)?/);
    const numeric = numMatch ? parseFloat(numMatch[0]) : null;
    fields[key] = { text: val, value: numeric };
  }
  if (!fields.LOADPCT && !fields.LINEV && !fields.STATUS) return null;

  const num = (k) => fields[k]?.value ?? null;
  const txt = (k) => fields[k]?.text ?? null;

  const loadpct = num('LOADPCT');
  let nominalpower = num('NOMPOWER');
  if (nominalpower == null || nominalpower <= 0) nominalpower = DEFAULT_NOMPOWER;

  // Real-time watts: (LOADPCT/100)*NOMPOWER. Fall back to direct watt fields if LOADPCT is absent.
  let watts = null;
  if (loadpct != null) {
    watts = (loadpct / 100) * nominalpower;
  } else {
    watts = num('WATTS') ?? num('OUTPOWER') ?? num('POWER');
  }

  return {
    ts: Date.now(),
    loadpct,
    nominalpower,
    watts: watts != null ? Math.round(watts * 10) / 10 : null,
    linev: num('LINEV'),
    outputv: num('OUTPUTV'),
    battv: num('BATTV'),
    linefreq: num('LINEFREQ'),
    bcharge: num('BCHARGE'),
    timeleft: num('TIMELEFT'),
    tonbatt: num('TONBATT'),
    cumonbatt: num('CUMONBATT'),
    status: txt('STATUS'),
    interm: num('ITEMP'),
    lastxfer: txt('LASTXFER'),
    numxfers: num('NUMXFERS'),
    model: txt('MODEL'),
    upsname: txt('UPSNAME'),
    source,
  };
}

// ---------------------------------------------------------------------------
// Readers
// ---------------------------------------------------------------------------

/** Read one status block from the apcupsd NIS TCP server using NIS length-prefixed framing. */
function readViaNis(cfg) {
  return new Promise((resolve, reject) => {
    const host = cfg.apcupsHost || '127.0.0.1';
    const port = Number(cfg.apcupsPort) || 3551;
    const socket = net.connect({ host, port });
    let chunks = Buffer.alloc(0);
    const lines = [];
    let settled = false;

    const finish = (err, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(t);
      try { socket.destroy(); } catch {}
      if (err) reject(err);
      else resolve(result);
    };

    const t = setTimeout(() => finish(new Error('NIS timeout')), 5000);

    socket.on('connect', () => {
      try {
        // apcupsd NIS protocol: 2-byte big-endian length + ASCII command ("status")
        const cmd = Buffer.from('status', 'ascii');
        const frame = Buffer.allocUnsafe(2 + cmd.length);
        frame.writeUInt16BE(cmd.length, 0);
        cmd.copy(frame, 2);
        socket.write(frame);
      } catch (e) {
        finish(e);
      }
    });

    socket.on('data', (d) => {
      chunks = Buffer.concat([chunks, d]);
      while (chunks.length >= 2) {
        const len = chunks.readUInt16BE(0);
        if (len === 0) {
          finish(null, lines.join(''));
          return;
        }
        if (chunks.length < 2 + len) break;
        lines.push(chunks.subarray(2, 2 + len).toString('utf8'));
        chunks = chunks.subarray(2 + len);
      }
    });

    socket.on('close', () => {
      if (lines.length > 0) finish(null, lines.join(''));
      else finish(new Error('NIS closed without data'));
    });

    socket.on('error', (e) => finish(e));
  });
}

/** Read one status block via the apcaccess CLI (fallback). */
function readViaApcaccess(cfg) {
  return new Promise((resolve, reject) => {
    const host = cfg.apcupsHost || '127.0.0.1';
    const port = Number(cfg.apcupsPort) || 3551;
    const args = ['-h', `${host}:${port}`, 'status'];
    const proc = spawn('apcaccess', args, { timeout: 5000 });
    let out = '';
    let err = '';
    let settled = false;
    const finish = (e, res) => {
      if (settled) return;
      settled = true;
      clearTimeout(t);
      if (e) reject(e);
      else resolve(res);
    };
    proc.stdout.on('data', (d) => (out += d));
    proc.stderr.on('data', (d) => (err += d));
    proc.on('error', (e) => finish(e));
    const t = setTimeout(() => {
      try { proc.kill(); } catch {}
      finish(new Error('apcaccess timeout'));
    }, 5500);
    proc.on('close', (code) => {
      if (out.trim()) finish(null, out);
      else finish(new Error(`apcaccess exited ${code}: ${err.trim()}`));
    });
  });
}

async function readSampleWithSource(cfg) {
  const source = cfg.apcupsSource || 'auto';
  if (source === 'nis') return { text: await readViaNis(cfg), source: 'nis' };
  if (source === 'apcaccess') return { text: await readViaApcaccess(cfg), source: 'apcaccess' };
  // auto: NIS primary, apcaccess fallback
  try {
    return { text: await readViaNis(cfg), source: 'nis' };
  } catch (e) {
    if (process.env.PT_LOG_RETRIES) console.debug('[collector] NIS failed, trying apcaccess:', e.message);
    return { text: await readViaApcaccess(cfg), source: 'apcaccess' };
  }
}

/** Attempt to read a status block per configuration, with fallback. */
export async function readSample(cfg) {
  const { text } = await readSampleWithSource(cfg);
  return text;
}

// ---------------------------------------------------------------------------
// Collector lifecycle
// ---------------------------------------------------------------------------

let timer = null;
let running = false;
let inFlight = false;
let savedCallback = null;
let latest = null;
const stats = { reads: 0, errors: 0, lastReadAt: null, lastErrorAt: null, lastError: null };

/**
 * @param {function(object, number)} onSample  called with (sample, readCount)
 */
export function startCollect(onSample) {
  if (onSample) savedCallback = onSample;
  if (running) return;
  running = true;
  loop(savedCallback);
}

export function stopCollect() {
  running = false;
  if (timer) { clearTimeout(timer); timer = null; }
}

/** Apply updated pollIntervalMs / host / port immediately when collector is running. */
export function rescheduleCollect() {
  if (!running) return;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!inFlight) {
    loop(savedCallback);
  }
}

function loop(onSample) {
  if (!running) return;
  if (inFlight) return;
  inFlight = true;
  const cfg = getConfig();
  poll(onSample)
    .catch((err) => {
      stats.errors++;
      stats.lastErrorAt = Date.now();
      stats.lastError = err.message;
      if (process.env.PT_LOG_RETRIES) console.warn('[collector] read failed:', err.message);
    })
    .finally(() => {
      inFlight = false;
      if (!running) return;
      const latestCfg = getConfig();
      const interval = Math.max(200, Number(latestCfg.pollIntervalMs || cfg.pollIntervalMs || 1000));
      timer = setTimeout(() => loop(onSample), interval);
    });
}

async function poll(onSample) {
  const cfg = getConfig();
  const { text, source } = await readSampleWithSource(cfg);
  const sample = parseStatus(text, source);
  if (!sample) throw new Error('Could not parse apcupsd output');
  insertRaw([sample]);
  stats.reads++;
  stats.lastReadAt = Date.now();
  stats.lastError = null;
  latest = sample;
  if (onSample) onSample(sample, stats.reads);
  return sample;
}

export function getStatus() {
  const cfg = getConfig();
  return {
    running,
    latest,
    stats,
    reads: stats.reads,
    errors: stats.errors,
    lastReadAt: stats.lastReadAt,
    lastErrorAt: stats.lastErrorAt,
    lastError: stats.lastError,
    host: cfg.apcupsHost,
    port: cfg.apcupsPort,
    source: cfg.apcupsSource,
    pollIntervalMs: cfg.pollIntervalMs,
  };
}

export function getLatest() {
  return latest;
}
