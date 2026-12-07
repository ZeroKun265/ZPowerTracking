// Singleton live state shared across the app.
// - latest sample (from WebSocket / initial fetch)
// - rolling per-metric point buffers for chart widgets

import { METRIC_KEYS } from './widgets';

const state = {
  latest: null,
  points: new Map(), // metric -> [{ ts, v }] ascending by ts
  windowMs: 900_000,
  listeners: new Set(),
};

function get(metric) {
  if (!state.points.has(metric)) state.points.set(metric, []);
  return state.points.get(metric);
}

function trim(metric) {
  const arr = get(metric);
  const cutoff = Date.now() - state.windowMs;
  while (arr.length && arr[0].ts < cutoff) arr.shift();
}

/** Merge historical/backfilled rows cleanly without dropping newer live WS points. */
export function seedSamples(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return;
  const sorted = [...rows].filter((r) => r && r.ts != null).sort((a, b) => a.ts - b.ts);
  if (sorted.length === 0) return;

  const newest = sorted[sorted.length - 1];
  if (!state.latest || newest.ts >= state.latest.ts) {
    state.latest = newest;
  }

  for (const key of METRIC_KEYS) {
    const existing = get(key);
    const mergedMap = new Map();
    for (const pt of existing) mergedMap.set(pt.ts, pt.v);
    for (const s of sorted) {
      const v = s[key];
      if (v != null && !Number.isNaN(v)) mergedMap.set(s.ts, v);
    }
    const merged = Array.from(mergedMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([ts, v]) => ({ ts, v }));
    state.points.set(key, merged);
    trim(key);
  }
  emit();
}

/** Ingest a live sample: update latest + append a point per metric. */
export function pushSample(sample) {
  if (!sample || sample.ts == null) return;
  if (!state.latest || sample.ts >= state.latest.ts) {
    state.latest = sample;
  }
  for (const key of METRIC_KEYS) {
    const v = sample[key];
    if (v == null || Number.isNaN(v)) continue;
    const arr = get(key);
    const last = arr[arr.length - 1];
    if (!last || sample.ts > last.ts) {
      arr.push({ ts: sample.ts, v });
    }
    trim(key);
  }
  emit();
}

/** Re-trim buffers when the live window size changes. */
export function setWindowMs(ms) {
  if (ms && ms > 0) state.windowMs = ms;
  for (const m of state.points.keys()) trim(m);
  emit();
}

export function getWindowMs() {
  return state.windowMs;
}

export function getOldestTs() {
  let oldest = Infinity;
  for (const arr of state.points.values()) {
    if (arr.length && arr[0].ts < oldest) oldest = arr[0].ts;
  }
  return isFinite(oldest) ? oldest : null;
}

export function getLatest() {
  return state.latest;
}

export function getPoints(metric) {
  return get(metric);
}

export function subscribe(fn) {
  state.listeners.add(fn);
  return () => state.listeners.delete(fn);
}

function emit() {
  for (const fn of state.listeners) {
    try {
      fn();
    } catch {}
  }
}
