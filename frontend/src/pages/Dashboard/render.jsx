import { Activity, BatteryCharging, Clock, Cpu, ShieldCheck, Zap } from 'lucide-react';
import { getPoints } from '../../lib/liveStore';
import { fmt, fmtCost, fmtDuration } from '../../lib/format';
import { METRICS } from '../../lib/widgets';
import Gauge from '../../charts/Gauge';
import LineChart from '../../charts/LineChart';

function formatMetricValue(metric, value, decimals = 0) {
  if (value == null || Number.isNaN(value)) return '—';
  if (metric === 'timeleft') return fmtDuration(value * 60);
  if (metric === 'tonbatt' || metric === 'cumonbatt') return fmtDuration(value);
  return fmt(value, decimals);
}

function statSubtext(metric, value, latest, threshold) {
  if (value == null || Number.isNaN(value)) return 'Waiting for reading';
  if (metric === 'watts') {
    const nom = latest?.nominalpower;
    const pct = nom ? `${fmt((value / nom) * 100, 0)}% of ${fmt(nom, 0)}W` : '';
    const state = value >= threshold ? 'PC Active' : 'PC Idle';
    return pct ? `${state} · ${pct}` : state;
  }
  if (metric === 'linev' && latest?.linefreq != null) {
    return `${fmt(latest.linefreq, 1)} Hz input`;
  }
  if (metric === 'outputv' && latest?.linev != null) {
    const diff = value - latest.linev;
    return `Input ${fmt(latest.linev, 1)} V (${diff >= 0 ? '+' : ''}${fmt(diff, 1)} V)`;
  }
  if (metric === 'bcharge' && latest?.timeleft != null) {
    return `${fmtDuration(latest.timeleft * 60)} runtime left`;
  }
  if (metric === 'timeleft' && latest?.bcharge != null) {
    return `${fmt(latest.bcharge, 0)}% battery charge`;
  }
  return METRICS[metric]?.category || '';
}

export function renderContent(w, metrics, latest, { config, summary } = {}) {
  const threshold = config?.pcActiveThresholdWatts ?? 35;
  const currency = config?.currencySymbol || '$';
  const price = config?.electricityPricePerKWh ?? 0.3;

  if (w.type === 'chart') {
    const series = (w.series && w.series.length ? w.series : ['watts', 'loadpct']).filter(
      (k) => Object.prototype.hasOwnProperty.call(METRICS, k),
    );
    const datasets = series.map((key, idx) => {
      const m = metrics[key] || METRICS[key];
      const pts = getPoints(key).map((p) => ({ x: p.ts, y: p.v }));
      return {
        label: `${m.label}${m.unit ? ` (${m.unit})` : ''}`,
        data: pts,
        borderColor: m.color,
        backgroundColor: m.color,
        yAxisID: idx === 1 && series.length > 1 ? 'y2' : 'y',
        unit: m.unit || '',
        fill: false,
      };
    });
    return (
      <div className="flex-1 min-h-0 px-2 pb-2 pt-1">
        <LineChart datasets={datasets} height="100%" />
      </div>
    );
  }

  if (w.type === 'gauge') {
    const value = latest?.[w.metric];
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center">
        <Gauge
          metric={w.metric}
          value={value}
          metrics={metrics}
          nominalPower={latest?.nominalpower}
        />
      </div>
    );
  }

  if (w.type === 'pc_uptime') {
    const watts = latest?.watts;
    const isActive = watts != null ? watts >= threshold : Boolean(summary?.pcActive);
    const sessionS = summary?.currentSessionS ?? 0;
    const todayOnS = summary?.today?.pc_on_s ?? 0;
    const todayPct = summary?.today?.pc_active_pct ?? 0;

    return (
      <div className="flex flex-1 min-h-0 flex-col justify-between px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div
              className={
                'flex h-8 w-8 items-center justify-center rounded-lg border ' +
                (isActive
                  ? 'border-emerald-700/70 bg-emerald-950 text-emerald-300'
                  : 'border-[#252f40] bg-[#1b2230] text-slate-400')
              }
            >
              <Cpu className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-semibold">
                {watts == null ? 'No reading' : isActive ? 'PC Active' : 'PC Idle'}
              </div>
              <div className="text-[11px] text-slate-400">
                {watts != null ? `${fmt(watts, 0)} W` : '—'} · threshold {threshold} W
              </div>
            </div>
          </div>
          <span
            className={
              'rounded border px-2 py-0.5 text-[10px] font-semibold ' +
              (isActive
                ? 'border-emerald-700 bg-emerald-950 text-emerald-300'
                : 'border-[#252f40] bg-[#1b2230] text-slate-400')
            }
          >
            {isActive ? 'ON' : 'IDLE'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 border-t border-[#252f40] pt-2.5">
          <div>
            <div className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-slate-500">
              <Clock className="h-3 w-3" /> Session
            </div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums text-slate-100">
              {isActive ? fmtDuration(sessionS) : '—'}
            </div>
          </div>
          <div>
            <div className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-slate-500">
              <Activity className="h-3 w-3" /> Today
            </div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums text-slate-100">
              {fmtDuration(todayOnS)}{' '}
              <span className="text-[11px] font-normal text-slate-400">({fmt(todayPct, 0)}%)</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (w.type === 'energy_cost') {
    const today = summary?.today;
    return (
      <div className="flex flex-1 min-h-0 flex-col justify-between px-4 py-3">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <div className="text-2xl font-semibold tabular-nums text-emerald-300">
              {today ? fmtCost(today.cost, currency) : `${currency}—`}
            </div>
            <div className="text-xs text-slate-400">
              {today ? `${fmt(today.energy_kwh, 3)} kWh today` : 'Calculating today…'}
            </div>
          </div>
          <div className="text-right text-[11px] text-slate-500">
            {fmtCost(price, currency, 3)}/kWh
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 border-t border-[#252f40] pt-2.5">
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500">Avg Power</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums">
              {today?.avg_load_w != null ? `${fmt(today.avg_load_w, 0)} W` : '—'}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500">Peak Power</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums">
              {today?.peak_load_w != null ? `${fmt(today.peak_load_w, 0)} W` : '—'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (w.type === 'ups_health') {
    const status = latest?.status || '—';
    const onBatt = /ONBATT|OFFBATT|CALIB/.test(status);
    const modelLabel = [latest?.upsname, latest?.model].filter(Boolean).join(' · ') || 'APC UPS';

    return (
      <div className="flex flex-1 min-h-0 flex-col justify-between px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={
                'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ' +
                (onBatt
                  ? 'border-amber-700/70 bg-amber-950 text-amber-300'
                  : 'border-blue-800/70 bg-blue-950 text-blue-300')
              }
            >
              {onBatt ? <Zap className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{status}</div>
              <div className="truncate text-[11px] text-slate-400">{modelLabel}</div>
            </div>
          </div>
          {latest?.bcharge != null && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded border border-cyan-800 bg-cyan-950 px-2 py-0.5 text-xs font-semibold text-cyan-300">
              <BatteryCharging className="h-3.5 w-3.5" />
              {fmt(latest.bcharge, 0)}%
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 border-t border-[#252f40] pt-2.5 text-xs">
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500">Runtime</div>
            <div className="mt-0.5 font-semibold tabular-nums">
              {latest?.timeleft != null ? fmtDuration(latest.timeleft * 60) : '—'}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500">Line V</div>
            <div className="mt-0.5 font-semibold tabular-nums">
              {latest?.linev != null ? `${fmt(latest.linev, 1)}V` : '—'}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500">Output V</div>
            <div className="mt-0.5 font-semibold tabular-nums">
              {latest?.outputv != null ? `${fmt(latest.outputv, 1)}V` : '—'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Default: stat card
  const m = metrics[w.metric] || METRICS[w.metric] || { label: w.metric, unit: '', decimals: 0, color: '#e5eaf3' };
  const value = latest?.[w.metric];
  const show = formatMetricValue(w.metric, value, m.decimals ?? 0);
  const sub = statSubtext(w.metric, value, latest, threshold);

  return (
    <div className="flex flex-1 min-h-0 flex-col items-center justify-center gap-1 px-3 py-2 text-center">
      <div className="flex items-baseline gap-1.5">
        <span className="text-3xl font-semibold tabular-nums" style={{ color: m.color }}>
          {show}
        </span>
        {m.unit && value != null && w.metric !== 'timeleft' && w.metric !== 'tonbatt' && w.metric !== 'cumonbatt' && (
          <span className="text-sm font-medium text-slate-400">{m.unit}</span>
        )}
      </div>
      <div className="text-xs text-slate-400">{sub}</div>
    </div>
  );
}
