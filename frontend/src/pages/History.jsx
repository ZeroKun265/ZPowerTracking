import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, CalendarClock, RefreshCw } from 'lucide-react';
import { api } from '../api';
import { fmt, fmtCost, fmtDuration, fmtDateTime } from '../lib/format';
import { METRICS } from '../lib/widgets';
import LineChart from '../charts/LineChart';

const TIERS = [
  { id: 'raw', label: 'Raw' },
  { id: 'hourly', label: 'Hourly' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
];

const PRESETS = ['1h', '6h', '24h', '7d', '30d', '90d', '365d'];

function presetMs(id) {
  const map = {
    '1h': 3_600_000,
    '6h': 6 * 3_600_000,
    '24h': 24 * 3_600_000,
    '7d': 7 * 86_400_000,
    '30d': 30 * 86_400_000,
    '90d': 90 * 86_400_000,
    '365d': 365 * 86_400_000,
  };
  return map[id] ?? 3_600_000;
}

const DEFAULT_RANGE = { raw: '1h', hourly: '24h', daily: '7d', weekly: '30d', monthly: '365d' };

const RAW_VIEWS = [
  { id: 'power', label: 'Power & Load' },
  { id: 'voltage', label: 'Line & Output Voltage' },
  { id: 'battery', label: 'Battery % & Runtime' },
];

const ROLLUP_VIEWS = [
  { id: 'energy', label: 'Energy & Load %' },
  { id: 'power', label: 'Avg & Peak Watts' },
  { id: 'voltage', label: 'Line Voltage Min / Max' },
];

function isRollup(tier) {
  return tier !== 'raw';
}

function buildDatasets(tier, view, series) {
  const toPts = (key) =>
    series
      .map((s) => ({ x: s.ts, y: s[key] }))
      .filter((p) => p.y != null && !Number.isNaN(p.y));

  if (isRollup(tier)) {
    if (view === 'power') {
      return [
        { label: 'Avg Load (W)', data: toPts('avg_load_w'), borderColor: METRICS.watts.color, yAxisID: 'y', unit: 'W' },
        { label: 'Peak Load (W)', data: toPts('peak_load_w'), borderColor: '#f97316', yAxisID: 'y', unit: 'W' },
      ];
    }
    if (view === 'voltage') {
      return [
        { label: 'Min Line Voltage (V)', data: toPts('min_linev'), borderColor: METRICS.linev.color, yAxisID: 'y', unit: 'V' },
        { label: 'Max Line Voltage (V)', data: toPts('max_linev'), borderColor: METRICS.outputv.color, yAxisID: 'y', unit: 'V' },
      ];
    }
    return [
      { label: 'Energy (kWh)', data: toPts('energy_kwh'), borderColor: METRICS.bcharge.color, yAxisID: 'y', unit: 'kWh' },
      { label: 'Avg Load (%)', data: toPts('avg_load_pct'), borderColor: METRICS.loadpct.color, yAxisID: 'y2', unit: '%' },
    ];
  }

  if (view === 'voltage') {
    return [
      { label: METRICS.linev.label, data: toPts('linev'), borderColor: METRICS.linev.color, yAxisID: 'y', unit: 'V' },
      { label: METRICS.outputv.label, data: toPts('outputv'), borderColor: METRICS.outputv.color, yAxisID: 'y', unit: 'V' },
    ];
  }
  if (view === 'battery') {
    return [
      { label: METRICS.bcharge.label, data: toPts('bcharge'), borderColor: METRICS.bcharge.color, yAxisID: 'y', unit: '%' },
      { label: METRICS.timeleft.label, data: toPts('timeleft'), borderColor: METRICS.timeleft.color, yAxisID: 'y2', unit: 'min' },
    ];
  }
  return [
    { label: METRICS.watts.label, data: toPts('watts'), borderColor: METRICS.watts.color, yAxisID: 'y', unit: 'W' },
    { label: METRICS.loadpct.label, data: toPts('loadpct'), borderColor: METRICS.loadpct.color, yAxisID: 'y2', unit: '%' },
  ];
}

function Totals({ totals, currency }) {
  const cards = [];
  if (totals.energy_kwh != null) {
    cards.push({ label: 'Energy', value: `${fmt(totals.energy_kwh, 3)} kWh`, sub: fmtCost(totals.cost, currency) });
  }
  if (totals.avg_load_w != null) {
    cards.push({ label: 'Avg Load', value: `${fmt(totals.avg_load_w, 0)} W`, sub: null });
  }
  if (totals.peak_load_w != null) {
    cards.push({ label: 'Peak Load', value: `${fmt(totals.peak_load_w, 0)} W`, sub: null });
  }
  if (totals.pc_on_s != null) {
    cards.push({
      label: 'PC Uptime',
      value: fmtDuration(totals.pc_on_s),
      sub: totals.pc_active_pct != null ? `${fmt(totals.pc_active_pct, 1)}% active` : null,
    });
  }
  if (totals.min_linev != null || totals.max_linev != null) {
    cards.push({
      label: 'Line Voltage',
      value:
        totals.min_linev != null && totals.max_linev != null
          ? `${fmt(totals.min_linev, 1)}–${fmt(totals.max_linev, 1)} V`
          : `${fmt(totals.min_linev ?? totals.max_linev, 1)} V`,
      sub: null,
    });
  }
  if (totals.onbatt_events != null && totals.onbatt_events > 0) {
    cards.push({
      label: 'On-Battery',
      value: `${totals.onbatt_events} event${totals.onbatt_events === 1 ? '' : 's'}`,
      sub: fmtDuration(totals.onbatt_duration_s),
    });
  }
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {cards.map((c) => (
        <div key={c.label} className="card p-4">
          <div className="text-xs text-slate-400">{c.label}</div>
          <div className="mt-1 text-lg font-semibold tabular-nums">{c.value}</div>
          {c.sub && <div className="text-[11px] text-slate-500">{c.sub}</div>}
        </div>
      ))}
    </div>
  );
}

export default function History({ config }) {
  const [tier, setTier] = useState('raw');
  const [preset, setPreset] = useState('1h');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [mode, setMode] = useState('preset'); // 'preset' | 'custom'
  const [view, setView] = useState('power');
  const [refreshTick, setRefreshTick] = useState(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const currency = config?.currencySymbol || '$';

  const selectTier = (t) => {
    setTier(t);
    setMode('preset');
    setPreset(DEFAULT_RANGE[t] ?? '1h');
    setView(isRollup(t) ? 'energy' : 'power');
  };

  const range = useMemo(() => {
    if (mode === 'custom') {
      const from = custom.from ? new Date(custom.from).getTime() : undefined;
      const to = custom.to ? new Date(custom.to).getTime() : undefined;
      return { from, to };
    }
    const ms = presetMs(preset ?? DEFAULT_RANGE[tier] ?? '1h');
    return { from: Date.now() - ms, to: undefined };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, preset, custom, tier, refreshTick]);

  const fetchHistory = useCallback(() => {
    setRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    api
      .getAnalytics({ tier, from: range.from, to: range.to })
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message || 'Request failed');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tier, range.from, range.to, config?.electricityPricePerKWh, config?.pcActiveThresholdWatts]);

  const series = data?.series ?? [];
  const totals = data?.totals ?? null;
  const views = isRollup(tier) ? ROLLUP_VIEWS : RAW_VIEWS;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">History</h1>
          <p className="mt-1 text-sm text-slate-400">
            Explore raw samples or rolled-up summaries across any time range. Totals use your configured
            PC-on threshold ({config?.pcActiveThresholdWatts ?? 35}W) and electricity price ({fmtCost(config?.electricityPricePerKWh ?? 0.3, currency, 3)}/kWh).
          </p>
        </div>
        <button onClick={fetchHistory} className="btn">
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      {/* Controls */}
      <div className="card space-y-5 p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="mb-2 text-xs font-medium text-slate-400">Granularity</div>
            <div className="inline-flex rounded-lg border border-[#252f40] bg-[#0f131b] p-1">
              {TIERS.map((t) => (
                <button
                  key={t.id}
                  onClick={() => selectTier(t.id)}
                  className={
                    'rounded-md px-3 py-1.5 text-sm font-medium transition ' +
                    (tier === t.id ? 'bg-[#2563eb] text-white' : 'text-slate-400 hover:bg-[#1b2230] hover:text-slate-200')
                  }
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 text-xs font-medium text-slate-400">Chart metrics</div>
            <div className="inline-flex rounded-lg border border-[#252f40] bg-[#0f131b] p-1">
              {views.map((v) => (
                <button
                  key={v.id}
                  onClick={() => setView(v.id)}
                  className={
                    'rounded-md px-3 py-1.5 text-xs font-medium transition ' +
                    (view === v.id ? 'bg-[#252f40] text-white' : 'text-slate-400 hover:bg-[#1b2230] hover:text-slate-200')
                  }
                >
                  {v.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Range selector */}
        <div>
          <div className="mb-2 flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Time range</span>
            <span className="text-slate-500">
              {data ? `${fmtDateTime(data.from)} → ${fmtDateTime(data.to)}` : '—'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {PRESETS.map((p) => (
              <button
                key={p}
                onClick={() => {
                  setPreset(p);
                  setMode('preset');
                }}
                className={
                  'btn px-3 py-1.5 ' +
                  (mode === 'preset' && preset === p ? '!border-blue-500 !bg-[#1b2a47] !text-white' : '')
                }
              >
                {p}
              </button>
            ))}
            <button
              onClick={() => setMode('custom')}
              className={'btn ' + (mode === 'custom' ? '!border-blue-500 !bg-[#1b2a47] !text-white' : '')}
            >
              <CalendarClock className="h-4 w-4" />
              Custom
            </button>
          </div>

          {mode === 'custom' && (
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <div className="field">
                <label htmlFor="range-from" className="sr-only">From</label>
                <input
                  id="range-from"
                  type="datetime-local"
                  value={custom.from}
                  onChange={(e) => setCustom({ ...custom, from: e.target.value })}
                  className="input w-56"
                />
              </div>
              <div className="field">
                <label htmlFor="range-to" className="sr-only">To</label>
                <input
                  id="range-to"
                  type="datetime-local"
                  value={custom.to}
                  onChange={(e) => setCustom({ ...custom, to: e.target.value })}
                  className="input w-56"
                />
              </div>
              <span className="text-xs text-slate-500">Times are local.</span>
            </div>
          )}
        </div>
      </div>

      {/* Chart */}
      <div className="card p-5">
        {loading ? (
          <div className="flex h-64 items-center justify-center text-sm text-slate-500">Loading…</div>
        ) : error ? (
          <div className="flex h-64 items-center justify-center text-sm text-rose-300">{error}</div>
        ) : series.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center gap-2 text-center text-sm text-slate-500">
            <BarChart3 className="h-6 w-6 opacity-40" />
            No data for this range yet.{' '}
            {isRollup(tier) ? 'Rollup buckets populate as closed periods complete.' : 'Monitoring needs to collect samples.'}
          </div>
        ) : (
          <>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold">
                {isRollup(tier) ? `${TIERS.find((t) => t.id === tier)?.label} overview` : 'Raw telemetry'} ·{' '}
                <span className="font-normal text-slate-400">{views.find((v) => v.id === view)?.label}</span>
              </h2>
              <span className="text-xs text-slate-500">{series.length} points</span>
            </div>
            <LineChart datasets={buildDatasets(tier, view, series)} height={290} />
          </>
        )}
      </div>

      {/* Totals */}
      {totals && <Totals totals={totals} currency={currency} />}
    </div>
  );
}
