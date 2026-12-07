import { useCallback, useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import {
  Activity,
  BarChart3,
  Clock,
  DollarSign,
  Download,
  FileBarChart,
  RefreshCw,
  RotateCcw,
  Zap,
} from 'lucide-react';
import { api } from '../api';
import { fmt, fmtCost, fmtDateTime, fmtDuration } from '../lib/format';
import { METRICS } from '../lib/widgets';
import LineChart from '../charts/LineChart';

const TABS = [
  { id: 'hourly', label: 'Hourly' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
];

function formatLocalReportTitle(tier, startMs, endMs) {
  if (!startMs) return '—';
  const start = new Date(startMs);
  const end = new Date(endMs || startMs);
  switch (tier) {
    case 'hourly':
      return `${format(start, 'MMM d, yyyy')} · ${format(start, 'HH:mm')} – ${format(end, 'HH:mm')}`;
    case 'daily':
      return format(start, 'EEE, MMM d, yyyy');
    case 'weekly': {
      const endIncl = new Date(end.getTime() - 1);
      return `Week of ${format(start, 'MMM d, yyyy')} (${format(start, 'MMM d')} – ${format(endIncl, 'MMM d')})`;
    }
    case 'monthly':
      return format(start, 'MMMM yyyy');
    default:
      return format(start, 'MMM d, yyyy');
  }
}

function reportKey(r) {
  return `${r.in_progress ? 'live' : 'db'}-${r.bucket_start}`;
}

export default function Reports({ config }) {
  const [tier, setTier] = useState('daily');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedKey, setSelectedKey] = useState(null);

  // Temporary cost-per-kWh override (never persisted to config)
  const defaultRate = config?.electricityPricePerKWh ?? data?.pricePerKWh ?? 0.3;
  const currency = config?.currencySymbol || data?.currencySymbol || '$';
  const [overrideInput, setOverrideInput] = useState('');

  const effectiveRate = useMemo(() => {
    if (overrideInput !== '') {
      const n = Number(overrideInput);
      if (Number.isFinite(n) && n >= 0) return n;
    }
    return defaultRate;
  }, [overrideInput, defaultRate]);

  const isOverridden = overrideInput !== '' && Number(overrideInput) !== Number(defaultRate);

  const loadReports = useCallback(async (targetTier) => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getReports(targetTier);
      setData(res);
      const list = [...(res.current ? [res.current] : []), ...(res.reports || [])];
      setSelectedKey((prev) => {
        if (prev && list.some((r) => reportKey(r) === prev)) return prev;
        return list.length > 0 ? reportKey(list[0]) : null;
      });
    } catch (e) {
      setError(e?.message || 'Failed to load reports');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReports(tier);
  }, [tier, loadReports, config?.electricityPricePerKWh, config?.pcActiveThresholdWatts]);

  const items = useMemo(() => {
    if (!data) return [];
    const list = [];
    if (data.current) list.push(data.current);
    if (Array.isArray(data.reports)) list.push(...data.reports);
    return list;
  }, [data]);

  const selected = useMemo(
    () => items.find((r) => reportKey(r) === selectedKey) || items[0] || null,
    [items, selectedKey],
  );

  // Optional raw detail curve if samples for the selected bucket still exist within retention
  const [rawDetail, setRawDetail] = useState(null);
  useEffect(() => {
    if (!selected) {
      setRawDetail(null);
      return;
    }
    let cancelled = false;
    api
      .getAnalytics({
        tier: 'raw',
        from: selected.bucket_start,
        to: selected.in_progress ? Date.now() : selected.bucket_end,
      })
      .then((res) => {
        if (!cancelled) setRawDetail(res?.series?.length ? res.series : null);
      })
      .catch(() => {
        if (!cancelled) setRawDetail(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const dbRowCount = data?.reports?.length ?? 0;
  const exportUrl = api.exportReportsUrl(tier, isOverridden ? effectiveRate : undefined);

  return (
    <div className="space-y-5">
      {/* Header + Export */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Reports</h1>
          <p className="mt-1 text-sm text-slate-400">
            Browse rolled-up reports by frequency, test temporary electricity rates, or export all DB rows for a tier to Excel.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => loadReports(tier)} className="btn">
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
          <a
            href={exportUrl}
            download
            className={
              'btn btn-primary ' + (dbRowCount === 0 ? 'pointer-events-none opacity-45' : '')
            }
            title={
              dbRowCount === 0
                ? 'No finalized rows in DB for this tier yet'
                : `Export ${dbRowCount} ${tier} DB row(s) to Excel`
            }
          >
            <Download className="h-4 w-4" />
            Export {TABS.find((t) => t.id === tier)?.label} (.xlsx)
          </a>
        </div>
      </div>

      {/* Frequency Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#252f40] pb-3">
        <div className="inline-flex rounded-lg border border-[#252f40] bg-[#141922] p-1">
          {TABS.map((t) => {
            const active = tier === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTier(t.id)}
                className={
                  'rounded-md px-4 py-1.5 text-sm font-medium transition ' +
                  (active
                    ? 'bg-[#2563eb] text-white'
                    : 'text-slate-400 hover:bg-[#1b2230] hover:text-slate-200')
                }
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-400">
          {data && !data.compactionEnabled && (
            <span className="rounded border border-amber-700 bg-amber-950/70 px-2 py-0.5 text-amber-300">
              {tier} compaction disabled in Settings
            </span>
          )}
          <span>
            {dbRowCount} finalized {tier} {dbRowCount === 1 ? 'report' : 'reports'} in DB
          </span>
        </div>
      </div>

      {/* Master-detail split */}
      {loading ? (
        <div className="card p-12 text-center text-sm text-slate-400">Loading {tier} reports…</div>
      ) : error ? (
        <div className="card border-rose-800 p-8 text-center text-sm text-rose-300">{error}</div>
      ) : items.length === 0 ? (
        <div className="card flex flex-col items-center justify-center gap-2 p-14 text-center">
          <BarChart3 className="h-7 w-7 text-slate-500" />
          <div className="text-sm font-medium text-slate-300">No {tier} reports yet</div>
          <p className="max-w-md text-xs text-slate-500">
            Reports appear as telemetry is collected. The current open period shows up as soon as samples arrive, and finalized {tier} rows are saved to the database when each {tier.replace(/ly$/, '')} closes.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: Named Report List */}
          <div className="card overflow-hidden lg:col-span-5 xl:col-span-4">
            <div className="panel-header flex items-center justify-between px-4 py-2.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                {TABS.find((t) => t.id === tier)?.label} periods
              </span>
              <span className="text-xs text-slate-500">{items.length}</span>
            </div>
            <div className="max-h-[640px] divide-y divide-[#202938] overflow-y-auto">
              {items.map((r) => {
                const key = reportKey(r);
                const active = selected && reportKey(selected) === key;
                const title = formatLocalReportTitle(tier, r.bucket_start, r.bucket_end);
                const rowCost = (r.energy_kwh || 0) * effectiveRate;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedKey(key)}
                    className={
                      'flex w-full items-center justify-between gap-3 border-l-[3px] px-4 py-3 text-left transition ' +
                      (active
                        ? 'border-blue-500 bg-[#1b2230]'
                        : 'border-transparent hover:bg-[#171d28]')
                    }
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-slate-100">{title}</span>
                        {r.in_progress && (
                          <span className="shrink-0 rounded border border-emerald-700 bg-emerald-950 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                            LIVE
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-400">
                        {fmt(r.energy_kwh, 3)} kWh · Uptime {fmtDuration(r.pc_on_s)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-sm font-semibold tabular-nums text-emerald-300">
                        {fmtCost(rowCost, currency)}
                      </div>
                      <div className="text-[11px] tabular-nums text-slate-500">
                        {r.peak_load_w != null ? `Peak ${fmt(r.peak_load_w, 0)}W` : '—'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Selected Report Detail */}
          <div className="lg:col-span-7 xl:col-span-8">
            {selected && (
              <ReportDetail
                tier={tier}
                report={selected}
                currency={currency}
                defaultRate={defaultRate}
                effectiveRate={effectiveRate}
                overrideInput={overrideInput}
                isOverridden={isOverridden}
                onOverrideChange={setOverrideInput}
                rawDetail={rawDetail}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ReportDetail({
  tier,
  report,
  currency,
  defaultRate,
  effectiveRate,
  overrideInput,
  isOverridden,
  onOverrideChange,
  rawDetail,
}) {
  const title = formatLocalReportTitle(tier, report.bucket_start, report.bucket_end);
  const computedCost = (report.energy_kwh || 0) * effectiveRate;
  const savedCost = (report.energy_kwh || 0) * defaultRate;

  const chartDatasets = useMemo(() => {
    if (!rawDetail || rawDetail.length === 0) return null;
    return [
      {
        label: 'Power (W)',
        data: rawDetail.map((s) => ({ x: s.ts, y: s.watts })).filter((p) => p.y != null),
        borderColor: METRICS.watts.color,
        yAxisID: 'y',
        unit: 'W',
      },
      {
        label: 'Line Voltage (V)',
        data: rawDetail.map((s) => ({ x: s.ts, y: s.linev })).filter((p) => p.y != null),
        borderColor: METRICS.linev.color,
        yAxisID: 'y2',
        unit: 'V',
      },
    ];
  }, [rawDetail]);

  return (
    <div className="card overflow-hidden">
      <div className="panel-header flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#324056] bg-[#141922]">
            <FileBarChart className="h-4 w-4 text-blue-400" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-slate-100">{title}</h2>
              <span
                className={
                  'rounded border px-2 py-0.5 text-[10px] font-semibold ' +
                  (report.in_progress
                    ? 'border-emerald-700 bg-emerald-950 text-emerald-300'
                    : 'border-[#324056] bg-[#141922] text-slate-300')
                }
              >
                {report.in_progress ? 'IN PROGRESS' : 'FINALIZED'}
              </span>
            </div>
            <div className="mt-0.5 text-xs text-slate-400">
              {fmtDateTime(report.bucket_start)} → {fmtDateTime(report.bucket_end)} · Period duration {fmtDuration(report.duration_s)}
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-5 p-5">
        {/* Primary KPI Grid */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <MetricBox
            icon={Zap}
            accent="text-blue-400"
            label="Energy"
            value={`${fmt(report.energy_kwh, 3)} kWh`}
            sub={report.avg_load_pct != null ? `Avg load ${fmt(report.avg_load_pct, 1)}%` : null}
          />
          <MetricBox
            icon={Activity}
            accent="text-orange-400"
            label="Peak Power"
            value={report.peak_load_w != null ? `${fmt(report.peak_load_w, 0)} W` : '—'}
            sub="Highest draw"
          />
          <MetricBox
            icon={Activity}
            accent="text-cyan-400"
            label="Average Power"
            value={report.avg_load_w != null ? `${fmt(report.avg_load_w, 1)} W` : '—'}
            sub={report.avg_load_pct != null ? `${fmt(report.avg_load_pct, 1)}% UPS load` : null}
          />
          <MetricBox
            icon={Clock}
            accent="text-emerald-400"
            label="PC Uptime"
            value={fmtDuration(report.pc_on_s)}
            sub={report.pc_active_pct != null ? `${fmt(report.pc_active_pct, 1)}% active` : null}
          />
          <MetricBox
            icon={DollarSign}
            accent="text-emerald-300"
            label={isOverridden ? 'Simulated Cost' : 'Cost'}
            value={fmtCost(computedCost, currency)}
            sub={
              isOverridden
                ? `Saved rate: ${fmtCost(savedCost, currency)}`
                : `@ ${fmtCost(effectiveRate, currency, 3)}/kWh`
            }
            highlight={isOverridden}
          />
        </div>

        {/* Temporary Cost Override */}
        <div className="rounded-lg border border-[#252f40] bg-[#10141c] p-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-slate-200">
                Temporary cost override ({currency}/kWh)
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                Test what this period would cost at a different electricity rate. Temporary only — does not overwrite Settings.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                  {currency}
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="Temporary electricity rate override"
                  placeholder={String(defaultRate)}
                  value={overrideInput}
                  onChange={(e) => onOverrideChange(e.target.value)}
                  className="input w-32 pl-7 text-sm tabular-nums"
                />
              </div>
              {overrideInput !== '' && (
                <button
                  type="button"
                  onClick={() => onOverrideChange('')}
                  className="btn btn-sm"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Voltage & Battery Events */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-[#252f40] bg-[#10141c] p-3.5">
            <div className="text-[11px] uppercase tracking-wide text-slate-500">Line Voltage Range</div>
            <div className="mt-1 text-sm font-semibold tabular-nums text-slate-200">
              {report.min_linev != null && report.max_linev != null
                ? `${fmt(report.min_linev, 1)} – ${fmt(report.max_linev, 1)} V`
                : '—'}
            </div>
          </div>
          <div className="rounded-lg border border-[#252f40] bg-[#10141c] p-3.5">
            <div className="text-[11px] uppercase tracking-wide text-slate-500">Avg Battery Voltage</div>
            <div className="mt-1 text-sm font-semibold tabular-nums text-slate-200">
              {report.avg_battv != null ? `${fmt(report.avg_battv, 2)} V` : 'Not reported'}
            </div>
          </div>
          <div className="rounded-lg border border-[#252f40] bg-[#10141c] p-3.5">
            <div className="text-[11px] uppercase tracking-wide text-slate-500">On-Battery Events</div>
            <div className="mt-1 text-sm font-semibold tabular-nums text-slate-200">
              {report.onbatt_events ?? 0}× · {fmtDuration(report.onbatt_duration_s ?? 0)}
            </div>
          </div>
        </div>

        {/* Raw breakdown chart if within raw retention */}
        {chartDatasets && (
          <div className="rounded-lg border border-[#252f40] bg-[#10141c] p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">Power & Line Voltage Profile</span>
              <span className="text-[11px] text-slate-500">{rawDetail.length} raw samples</span>
            </div>
            <LineChart datasets={chartDatasets} height={210} />
          </div>
        )}
      </div>
    </div>
  );
}

function MetricBox({ icon: Icon, accent, label, value, sub, highlight }) {
  return (
    <div
      className={
        'rounded-lg border p-3.5 ' +
        (highlight
          ? 'border-emerald-700/80 bg-emerald-950/30'
          : 'border-[#252f40] bg-[#10141c]')
      }
    >
      <div className="flex items-center gap-1.5 text-xs text-slate-400">
        <Icon className={`h-3.5 w-3.5 ${accent}`} />
        <span>{label}</span>
      </div>
      <div className="mt-1.5 text-lg font-semibold tabular-nums text-slate-100">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>}
    </div>
  );
}
