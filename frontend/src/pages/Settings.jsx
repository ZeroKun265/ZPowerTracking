import { useEffect, useMemo, useState } from 'react';
import { Save, Zap } from 'lucide-react';
import { api } from '../api';

const SOURCES = [
  { id: 'auto', label: 'Auto (NIS preferred, apcaccess fallback)' },
  { id: 'nis', label: 'NIS TCP only' },
  { id: 'apcaccess', label: 'apcaccess CLI only' },
];

const RETENTION = [
  { label: '24 hours', days: 1 },
  { label: '7 days', days: 7 },
  { label: '30 days', days: 30 },
];

const POLL_PRESETS = [
  { label: '1s', ms: 1000 },
  { label: '2s', ms: 2000 },
  { label: '5s', ms: 5000 },
  { label: '10s', ms: 10_000 },
];

const LIVE_WINDOWS = [
  { label: '1m', ms: 60_000 },
  { label: '5m', ms: 300_000 },
  { label: '15m', ms: 900_000 },
  { label: '1h', ms: 3_600_000 },
];

const COMPACTION_TIERS = [
  { id: 'hourly', label: 'Hourly', hint: 'Buckets aligned to each hour (UTC).' },
  { id: 'daily', label: 'Daily', hint: 'UTC calendar days.' },
  { id: 'weekly', label: 'Weekly', hint: 'Mon–Sun weeks (UTC).' },
  { id: 'monthly', label: 'Monthly', hint: 'UTC calendar months.' },
];

function validate(f) {
  const errors = {};
  const port = Number(f.apcupsPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) errors.apcupsPort = 'Port 1–65535';
  if (Number(f.pollIntervalMs) < 200) errors.pollIntervalMs = 'At least 200ms';
  if (Number(f.rawRetentionDays) < 1) errors.rawRetentionDays = 'At least 1 day';
  if (Number(f.electricityPricePerKWh) < 0 || Number.isNaN(Number(f.electricityPricePerKWh))) {
    errors.electricityPricePerKWh = 'Cannot be negative';
  }
  if (Number(f.pcActiveThresholdWatts) < 0 || Number.isNaN(Number(f.pcActiveThresholdWatts))) {
    errors.pcActiveThresholdWatts = 'Cannot be negative';
  }
  const sym = (f.currencySymbol ?? '').trim();
  if (!sym) errors.currencySymbol = 'Required';
  else if (sym.length > 5) errors.currencySymbol = 'Max 5 characters';
  return errors;
}

function Section({ title, children, hint }) {
  return (
    <section className="card p-5">
      <div className="mb-4">
        <h2 className="text-sm font-semibold">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

export default function SettingsPage({ config, onConfig, control, onControl }) {
  const [f, setF] = useState(null);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState(''); // '' | 'saved' | 'error'

  useEffect(() => {
    if (!config) return;
    setF({
      apcupsSource: config.apcupsSource ?? 'auto',
      apcupsHost: config.apcupsHost ?? '127.0.0.1',
      apcupsPort: config.apcupsPort ?? 3551,
      pollIntervalMs: config.pollIntervalMs ?? 1000,
      rawRetentionDays: config.rawRetentionDays ?? 1,
      compaction: { ...(config.compaction || {}) },
      electricityPricePerKWh: config.electricityPricePerKWh ?? 0.3,
      currencySymbol: config.currencySymbol ?? '$',
      pcActiveThresholdWatts: config.pcActiveThresholdWatts ?? 35,
      dashboardLiveWindowMs: config.dashboardLiveWindowMs ?? 900_000,
    });
  }, [config]);

  const dirty = useMemo(() => {
    if (!f || !config) return false;
    return (
      f.apcupsSource !== config.apcupsSource ||
      f.apcupsHost !== config.apcupsHost ||
      Number(f.apcupsPort) !== Number(config.apcupsPort) ||
      Number(f.pollIntervalMs) !== Number(config.pollIntervalMs) ||
      Number(f.rawRetentionDays) !== Number(config.rawRetentionDays) ||
      Number(f.electricityPricePerKWh) !== Number(config.electricityPricePerKWh) ||
      String(f.currencySymbol ?? '').trim() !== String(config.currencySymbol ?? '').trim() ||
      Number(f.pcActiveThresholdWatts) !== Number(config.pcActiveThresholdWatts) ||
      Number(f.dashboardLiveWindowMs) !== Number(config.dashboardLiveWindowMs) ||
      COMPACTION_TIERS.some((t) => (f.compaction[t.id] !== false) !== (config.compaction?.[t.id] !== false))
    );
  }, [f, config]);

  const patch = useMemo(() => {
    if (!f) return null;
    const compaction = {};
    for (const t of COMPACTION_TIERS) compaction[t.id] = f.compaction[t.id] !== false;
    return {
      apcupsSource: f.apcupsSource,
      apcupsHost: f.apcupsHost.trim() || '127.0.0.1',
      apcupsPort: Number(f.apcupsPort),
      pollIntervalMs: Number(f.pollIntervalMs),
      rawRetentionDays: Number(f.rawRetentionDays),
      compaction,
      electricityPricePerKWh: Number(f.electricityPricePerKWh),
      currencySymbol: (f.currencySymbol ?? '$').trim() || '$',
      pcActiveThresholdWatts: Number(f.pcActiveThresholdWatts),
      dashboardLiveWindowMs: Number(f.dashboardLiveWindowMs),
    };
  }, [f]);

  const update = (key, value) => setF((prev) => ({ ...prev, [key]: value }));

  const onSave = async () => {
    if (!f) return;
    const errs = validate(f);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    try {
      const res = await api.saveConfig(patch);
      setErrors({});
      onConfig?.(res);
      setStatus('saved');
      setTimeout(() => setStatus(''), 1800);
    } catch {
      setStatus('error');
      setTimeout(() => setStatus(''), 2500);
    }
  };

  const toggleTier = (id) =>
    setF((prev) => ({ ...prev, compaction: { ...prev.compaction, [id]: prev.compaction[id] === false } }));

  if (!f) return <div className="card p-8 text-center text-sm text-slate-500">Loading settings…</div>;

  const windowOpt = LIVE_WINDOWS.find((w) => w.ms === Number(f.dashboardLiveWindowMs)) ?? {
    label: `${(Number(f.dashboardLiveWindowMs) / 60000).toFixed(0)}m`,
    ms: f.dashboardLiveWindowMs,
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Settings</h1>
          <p className="mt-1 text-sm text-slate-400">
            apcupsd connection, polling, storage, energy pricing, and desktop PC uptime detection.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {status === 'saved' && (
            <span className="btn-sm btn bg-emerald-500/15 text-emerald-300">
              <Save className="h-3.5 w-3.5" /> Saved
            </span>
          )}
          {status === 'error' && <span className="btn-sm btn btn-danger">Save failed</span>}
          <button
            onClick={onSave}
            disabled={!dirty}
            className={'btn btn-primary' + (!dirty ? ' pointer-events-none opacity-40' : '')}
          >
            <Save className="h-4 w-4" />
            Save all
          </button>
        </div>
      </div>

      {/* Connection */}
      <Section
        title="apcupsd connection"
        hint="How ZPowerTracking reads UPS telemetry. 'auto' prefers the NIS TCP port and falls back to the apcaccess CLI."
      >
        <div className="flex flex-wrap items-end gap-4">
          <div className="field">
            <label htmlFor="source">Source</label>
            <select
              id="source"
              value={f.apcupsSource}
              onChange={(e) => update('apcupsSource', e.target.value)}
              className="input w-72"
            >
              {SOURCES.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="host">Host</label>
            <input
              id="host"
              value={f.apcupsHost}
              onChange={(e) => update('apcupsHost', e.target.value)}
              className="input w-48"
            />
          </div>
          <div className="field">
            <label htmlFor="port">Port</label>
            <input
              id="port"
              type="number"
              min="1"
              max="65535"
              value={f.apcupsPort}
              onChange={(e) => update('apcupsPort', e.target.value)}
              className={'input w-28' + (errors.apcupsPort ? ' border-rose-500/60' : '')}
            />
            {errors.apcupsPort && <span className="text-[11px] text-rose-300">{errors.apcupsPort}</span>}
          </div>
        </div>
      </Section>

      {/* Polling */}
      <Section
        title="Polling interval"
        hint="How often status is read from apcupsd. Takes effect immediately when saved."
      >
        <div className="flex flex-wrap items-center gap-2">
          {POLL_PRESETS.map((p) => (
            <button
              key={p.ms}
              onClick={() => update('pollIntervalMs', p.ms)}
              className={'btn px-3 py-1.5' + (Number(f.pollIntervalMs) === p.ms ? ' !border-blue-500 !bg-[#1b2a47] !text-white' : '')}
            >
              {p.label}
            </button>
          ))}
          <div className="field ml-2">
            <input
              id="poll-custom"
              type="number"
              min="200"
              step="100"
              value={f.pollIntervalMs}
              onChange={(e) => update('pollIntervalMs', e.target.value)}
              className={'input w-28' + (errors.pollIntervalMs ? ' border-rose-500/60' : '')}
            />
            <label htmlFor="poll-custom" className="text-[11px]">Custom ms</label>
          </div>
          {errors.pollIntervalMs && <span className="text-[11px] text-rose-300">{errors.pollIntervalMs}</span>}
        </div>
      </Section>

      {/* Storage & Compaction */}
      <Section
        title="Storage & rollup compaction"
        hint="Raw high-resolution samples are pruned after the retention window, while rolled-up hourly/daily/weekly/monthly summaries are kept long-term."
      >
        <div className="flex flex-wrap items-end gap-4">
          <div className="field">
            <label htmlFor="retention">Raw sample retention</label>
            <select
              id="retention"
              value={f.rawRetentionDays}
              onChange={(e) => update('rawRetentionDays', Number(e.target.value))}
              className="input w-52"
            >
              {RETENTION.map((r) => (
                <option key={r.days} value={r.days}>{r.label}</option>
              ))}
            </select>
          </div>
          {errors.rawRetentionDays && <span className="text-[11px] text-rose-300">{errors.rawRetentionDays}</span>}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {COMPACTION_TIERS.map((t) => (
            <label
              key={t.id}
              className={
                'flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition' +
                (f.compaction[t.id] !== false ? ' border-[#324056] bg-[#1b2230]' : ' border-[#202837] bg-[#10141c] text-slate-500')
              }
            >
              <input
                type="checkbox"
                checked={f.compaction[t.id] !== false}
                onChange={() => toggleTier(t.id)}
                className="mt-0.5 h-4 w-4"
              />
              <div>
                <div className="text-sm font-medium">{t.label}</div>
                <div className="text-[11px]">{t.hint}</div>
              </div>
            </label>
          ))}
        </div>
      </Section>

      {/* Energy & Cost & PC Uptime */}
      <Section
        title="Energy, cost & PC uptime detection"
        hint="Cost is kWh × price using your currency symbol everywhere. Any power reading at or above the PC-on threshold counts toward desktop PC uptime (no alarms)."
      >
        <div className="flex flex-wrap items-end gap-4">
          <div className="field">
            <label htmlFor="price">Electricity price / kWh</label>
            <input
              id="price"
              type="number"
              min="0"
              step="0.01"
              value={f.electricityPricePerKWh}
              onChange={(e) => update('electricityPricePerKWh', e.target.value)}
              className={'input w-32' + (errors.electricityPricePerKWh ? ' border-rose-500/60' : '')}
            />
          </div>
          <div className="field">
            <label htmlFor="currency">Currency symbol</label>
            <input
              id="currency"
              maxLength={5}
              value={f.currencySymbol}
              onChange={(e) => update('currencySymbol', e.target.value)}
              className={'input w-24' + (errors.currencySymbol ? ' border-rose-500/60' : '')}
            />
          </div>
          <div className="field">
            <label htmlFor="pc-threshold">PC-on threshold (watts)</label>
            <input
              id="pc-threshold"
              type="number"
              min="0"
              value={f.pcActiveThresholdWatts}
              onChange={(e) => update('pcActiveThresholdWatts', e.target.value)}
              className={'input w-32' + (errors.pcActiveThresholdWatts ? ' border-rose-500/60' : '')}
            />
          </div>
        </div>
        {(errors.electricityPricePerKWh || errors.pcActiveThresholdWatts || errors.currencySymbol) && (
          <div className="mt-2 text-[11px] text-rose-300">
            {[errors.electricityPricePerKWh, errors.pcActiveThresholdWatts, errors.currencySymbol].filter(Boolean).join(' · ')}
          </div>
        )}
      </Section>

      {/* Dashboard */}
      <Section title="Dashboard" hint="Default rolling time window shown on live dashboard charts.">
        <div className="flex flex-wrap items-center gap-2">
          {LIVE_WINDOWS.map((w) => (
            <button
              key={w.ms}
              onClick={() => update('dashboardLiveWindowMs', w.ms)}
              className={'btn px-3 py-1.5' + (Number(f.dashboardLiveWindowMs) === w.ms ? ' !border-blue-500 !bg-[#1b2a47] !text-white' : '')}
            >
              {w.label}
            </button>
          ))}
          <span className="ml-2 text-xs text-slate-500">Default window: {windowOpt.label}</span>
        </div>
      </Section>

      {/* Monitoring */}
      <MonitoringCard control={control} onControl={onControl} />
    </div>
  );
}

function MonitoringCard({ control, onControl }) {
  const [busy, setBusy] = useState(false);

  const doControl = async (action) => {
    setBusy(true);
    try {
      const res = await api.setControl(action);
      onControl?.(res);
    } catch {}
    setTimeout(() => setBusy(false), 400);
  };

  const running = control?.running === true;
  const reads = control?.reads ?? control?.stats?.reads ?? 0;

  return (
    <Section
      title="Monitoring"
      hint="Pause data collection without stopping the web server. Resuming continues from where it left off."
    >
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <span className={'h-2.5 w-2.5 rounded-full ' + (running ? 'bg-emerald-400' : 'bg-rose-400')} />
          <span className="text-sm">{running ? 'Monitoring running' : 'Monitoring paused'}</span>
          <span className="text-xs text-slate-500">{reads} reads</span>
        </div>
        <button
          onClick={() => doControl(running ? 'pause' : 'resume')}
          disabled={busy}
          className={'btn btn-sm ' + (running ? 'btn-danger' : 'btn-primary')}
        >
          <Zap className="h-3.5 w-3.5" />
          {running ? 'Pause monitoring' : 'Resume monitoring'}
        </button>
      </div>
    </Section>
  );
}
