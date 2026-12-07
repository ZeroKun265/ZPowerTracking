const ONBATTERY_RE = /ONBATT|CALIB|OFFBATT/;

/**
 * Aggregate raw samples within a window [bStart, bEnd] using a left-endpoint
 * Riemann sum over actual sample timestamps.
 * @param {Array<object>} samples  sorted ascending by ts
 * @param {number} bEnd            bucket/window end in ms (caps final interval)
 * @param {number} threshold       watts at or above which PC is considered "on"
 * @param {object} [opts]
 * @param {number} [opts.maxGapMs=60000]  cap single-interval dt (the configured poll interval) to avoid counting downtime gaps as energy
 * @param {number|null} [opts.nextTsAfterEnd=null] optional timestamp of first sample after bEnd
 */
export function aggregateSamples(samples, bEnd, threshold = 35, opts = {}) {
  const maxGapMs = opts.maxGapMs ?? 60_000;
  const nextTsAfterEnd = opts.nextTsAfterEnd ?? null;

  let energy_kwh = 0;
  let wWeighted = 0;
  let dtTotal = 0;
  let wSum = 0;
  let pSum = 0;
  let cnt = 0;
  let peak = 0;
  let minV = Infinity;
  let maxV = -Infinity;
  let bSum = 0;
  let bCnt = 0;
  let pc_on_s = 0;
  let onbatt_events = 0;
  let onbatt_duration_s = 0;
  let prevWasBatt = false;

  for (let i = 0; i < samples.length; i++) {
    const r = samples[i];
    const w = r.watts ?? 0;

    let nextTs = r.ts;
    if (i < samples.length - 1) {
      nextTs = Math.min(samples[i + 1].ts, bEnd);
    } else if (nextTsAfterEnd != null && nextTsAfterEnd > r.ts) {
      nextTs = Math.min(nextTsAfterEnd, bEnd);
    }
    const rawDt = Math.max(0, nextTs - r.ts);
    const dtMs = Math.min(rawDt, maxGapMs);

    if (dtMs > 0) {
      energy_kwh += (w * dtMs) / 3.6e9; // watts·ms → kWh
      wWeighted += w * dtMs;
      dtTotal += dtMs;
    }
    if (w >= threshold && dtMs > 0) pc_on_s += dtMs / 1000;

    wSum += w;
    if (r.loadpct != null) pSum += r.loadpct;
    cnt++;
    if (w > peak) peak = w;

    if (r.linev != null) {
      if (r.linev < minV) minV = r.linev;
      if (r.linev > maxV) maxV = r.linev;
    }
    if (r.battv != null) {
      bSum += r.battv;
      bCnt++;
    }

    const isBatt = Boolean(r.status && ONBATTERY_RE.test(r.status));
    if (isBatt && !prevWasBatt) onbatt_events++;
    if (isBatt && dtMs > 0) onbatt_duration_s += dtMs / 1000;
    prevWasBatt = isBatt;
  }

  const duration_s = dtTotal > 0 ? dtTotal / 1000 : 0;
  return {
    energy_kwh: round6(energy_kwh),
    avg_load_w: dtTotal > 0 ? round4(wWeighted / dtTotal) : cnt ? round4(wSum / cnt) : null,
    avg_load_pct: cnt ? round4(pSum / cnt) : null,
    peak_load_w: cnt ? round4(peak) : null,
    min_linev: isFinite(minV) ? round2(minV) : null,
    max_linev: isFinite(maxV) ? round2(maxV) : null,
    avg_battv: bCnt ? round2(bSum / bCnt) : null,
    pc_on_s: round2(pc_on_s),
    onbatt_events,
    onbatt_duration_s: round2(onbatt_duration_s),
    samples: cnt,
    duration_s,
  };
}

/** Sum a rollup series (already has energy_kwh, cost) into window totals. */
export function sumRollupRows(rows) {
  const totals = {
    energy_kwh: 0,
    cost: 0,
    pc_on_s: 0,
    onbatt_events: 0,
    onbatt_duration_s: 0,
    avg_load_w: null,
    avg_load_pct: null,
    peak_load_w: null,
    min_linev: Infinity,
    max_linev: -Infinity,
  };

  let loadWWeighted = 0;
  let loadPctWeighted = 0;
  let loadWeight = 0;
  let pctWeight = 0;

  for (const r of rows) {
    totals.energy_kwh += r.energy_kwh || 0;
    totals.cost += r.cost || 0;
    totals.pc_on_s += r.pc_on_s || 0;
    totals.onbatt_events += r.onbatt_events || 0;
    totals.onbatt_duration_s += r.onbatt_duration_s || 0;

    if (r.peak_load_w != null && (totals.peak_load_w == null || r.peak_load_w > totals.peak_load_w)) {
      totals.peak_load_w = r.peak_load_w;
    }
    if (r.min_linev != null && r.min_linev < totals.min_linev) totals.min_linev = r.min_linev;
    if (r.max_linev != null && r.max_linev > totals.max_linev) totals.max_linev = r.max_linev;

    const w = r.duration_s || 1;
    if (r.avg_load_w != null && r.peak_load_w != null) {
      loadWWeighted += r.avg_load_w * w;
      loadWeight += w;
    }
    if (r.avg_load_pct != null) {
      loadPctWeighted += r.avg_load_pct * w;
      pctWeight += w;
    }
  }

  totals.energy_kwh = round6(totals.energy_kwh);
  totals.cost = round4(totals.cost);
  totals.pc_on_s = round2(totals.pc_on_s);
  totals.onbatt_duration_s = round2(totals.onbatt_duration_s);
  totals.avg_load_w = loadWeight > 0 ? round4(loadWWeighted / loadWeight) : null;
  totals.avg_load_pct = pctWeight > 0 ? round4(loadPctWeighted / pctWeight) : null;
  totals.min_linev = isFinite(totals.min_linev) ? round2(totals.min_linev) : null;
  totals.max_linev = isFinite(totals.max_linev) ? round2(totals.max_linev) : null;
  return totals;
}

/**
 * Compute live PC activity status, current continuous active session duration,
 * and today's energy/cost/uptime summary from ascending raw samples.
 */
export function computeLiveSummary(
  samples,
  { now = Date.now(), threshold = 35, price = 0, maxGapMs = 60_000, todayStartMs } = {},
) {
  const startOfToday =
    todayStartMs ??
    (() => {
      const d = new Date(now);
      d.setHours(0, 0, 0, 0);
      return d.getTime();
    })();

  const latest = samples.length ? samples[samples.length - 1] : null;
  const fresh = latest != null && now - latest.ts <= maxGapMs;
  const pcActive = fresh && (latest.watts ?? 0) >= threshold;

  // Walk backward from latest sample to measure continuous PC active session.
  let currentSessionS = 0;
  if (pcActive) {
    let sessionStart = latest.ts;
    for (let i = samples.length - 2; i >= 0; i--) {
      const cur = samples[i];
      const next = samples[i + 1];
      if (next.ts - cur.ts > maxGapMs) break;
      if ((cur.watts ?? 0) < threshold) break;
      sessionStart = cur.ts;
    }
    currentSessionS = Math.max(0, Math.round((now - sessionStart) / 1000));
  }

  const todaySamples = samples.filter((s) => s.ts >= startOfToday && s.ts <= now);
  const todayAgg = aggregateSamples(todaySamples, now, threshold, { maxGapMs });
  const todayElapsedS = Math.max(0, (now - startOfToday) / 1000);

  return {
    now,
    thresholdWatts: threshold,
    pcActive,
    currentWatts: latest?.watts ?? null,
    currentSessionS,
    todayStartMs: startOfToday,
    today: {
      ...todayAgg,
      cost: round4(todayAgg.energy_kwh * (Number(price) || 0)),
      pc_active_pct: activePct(todayAgg.pc_on_s, todayElapsedS),
    },
  };
}

export function round6(n) { return Math.round(n * 1e6) / 1e6; }
export function round4(n) { return Math.round(n * 1e4) / 1e4; }
export function round2(n) { return Math.round(n * 100) / 100; }

/** Format seconds into a human string (e.g. "2h 3m 4s" or "45s"). */
export function formatDuration(totalSeconds) {
  if (!isFinite(totalSeconds) || totalSeconds < 0) return '0s';
  const s = Math.floor(totalSeconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const parts = [];
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  if (sec || parts.length === 0) parts.push(`${sec}s`);
  return parts.join(' ');
}

/** Active percentage from on-duration and window duration. */
export function activePct(pcOnS, windowS) {
  if (!windowS || windowS <= 0) return 0;
  return round2(Math.min(100, (pcOnS / windowS) * 100));
}
