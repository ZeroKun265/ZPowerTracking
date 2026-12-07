import { useCallback, useEffect, useState } from 'react';
import { BarChart3, FileBarChart, Gauge, History, Settings, Zap } from 'lucide-react';
import { useWebSocket } from './hooks/useWebSocket';
import { pushSample, seedSamples, setWindowMs } from './lib/liveStore';
import { api } from './api';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import Dashboard from './pages/Dashboard/Dashboard.jsx';
import HistoryPage from './pages/History.jsx';
import Reports from './pages/Reports.jsx';
import SettingsPage from './pages/Settings.jsx';

const NAV = [
  { id: 'dashboard', path: '/dashboard', label: 'Dashboard', icon: Gauge },
  { id: 'history', path: '/history', label: 'History', icon: History },
  { id: 'reports', path: '/reports', label: 'Reports', icon: FileBarChart },
  { id: 'settings', path: '/settings', label: 'Settings', icon: Settings },
];

function pageFromPath(pathname) {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/dashboard') return 'dashboard';
  const match = NAV.find((item) => item.path === clean);
  return match ? match.id : 'dashboard';
}

export default function App() {
  const [page, setPage] = useState(() => pageFromPath(window.location.pathname));
  const [config, setConfig] = useState(null);
  const [control, setControl] = useState({ running: false, reads: 0, lastReadAt: null, lastError: null });
  const [apiError, setApiError] = useState('');

  const running = control.running === true;

  const navigate = useCallback((nextPage) => {
    setPage(nextPage);
    const target = NAV.find((n) => n.id === nextPage)?.path || '/dashboard';
    if (window.location.pathname !== target) {
      window.history.pushState(null, '', target);
    }
  }, []);

  useEffect(() => {
    const onPop = () => setPage(pageFromPath(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const liveWs = useWebSocket((msg) => {
    if (msg?.type === 'sample' && msg.sample) pushSample(msg.sample);
    if (msg?.type === 'collector' && msg.status) setControl(msg.status);
    if (msg?.type === 'config' && msg.config) {
      setConfig((prev) => ({ ...(prev || {}), ...msg.config }));
      if (msg.config.dashboardLiveWindowMs) {
        setWindowMs(msg.config.dashboardLiveWindowMs);
      }
    }
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [cfg, ctl, ups] = await Promise.all([
          api.getConfig(),
          api.getControl(),
          api.getUps().catch(() => null),
        ]);
        if (cancelled) return;
        setApiError('');
        setConfig(cfg);
        setControl(ctl);
        const winMs = cfg?.dashboardLiveWindowMs || 900_000;
        setWindowMs(winMs);
        api
          .getTelemetry({
            tier: 'raw',
            from: Date.now() - winMs,
            limit: 10000,
          })
          .then((res) => {
            if (cancelled) return;
            const rows = Array.isArray(res?.rows) ? res.rows : [];
            if (ups?.row) rows.push(ups.row);
            seedSamples(rows);
          })
          .catch(() => {
            if (ups?.row) pushSample(ups.row);
          });
      } catch (err) {
        if (cancelled) return;
        setApiError(
          `Cannot connect to ZPowerTracking backend (${err?.message || 'network error'}). Make sure the backend is running on port 3000 (\`npm start\`).`,
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="flex h-screen overflow-hidden bg-[#0b0e14] text-[#e6ecf5]">
      <Sidebar
        page={page}
        onPage={navigate}
        running={running}
        liveWs={liveWs}
        onControl={setControl}
      />
      <main className="flex-1 overflow-y-auto">
        <TopBar wsStatus={liveWs} control={control} config={config} />
        <div className="mx-auto max-w-[1440px] px-5 py-6">
          {apiError && (
            <div className="mb-4 rounded-lg border border-rose-700 bg-rose-950/60 px-4 py-3 text-sm text-rose-200">
              {apiError}
            </div>
          )}
          <ErrorBoundary key={page}>
            {page === 'dashboard' && <Dashboard config={config} />}
            {page === 'history' && <HistoryPage config={config} />}
            {page === 'reports' && <Reports config={config} />}
            {page === 'settings' && (
              <SettingsPage
                config={config}
                onConfig={(next) => {
                  setConfig(next);
                  if (next?.dashboardLiveWindowMs) setWindowMs(next.dashboardLiveWindowMs);
                }}
                control={control}
                onControl={setControl}
              />
            )}
          </ErrorBoundary>
        </div>
      </main>
    </div>
  );
}

function Sidebar({ page, onPage, running, liveWs, onControl }) {
  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-[#252f40] bg-[#0f131b]">
      <div className="flex items-center gap-2.5 border-b border-[#252f40] px-4 py-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600">
          <Zap className="h-4 w-4 text-white" />
        </div>
        <div>
          <div className="text-sm font-semibold tracking-tight text-slate-100">ZPowerTracking</div>
          <div className="text-[11px] text-slate-500">apcupsd monitor</div>
        </div>
      </div>

      <nav className="flex-1 space-y-1 px-2.5 py-3">
        {NAV.map((item) => {
          const Icon = item.icon;
          const active = page === item.id;
          return (
            <a
              key={item.id}
              href={item.path}
              onClick={(e) => {
                e.preventDefault();
                onPage(item.id);
              }}
              className={
                'flex w-full items-center gap-3 rounded-lg border-l-[3px] px-3 py-2 text-sm font-medium transition ' +
                (active
                  ? 'border-blue-500 bg-[#1b2230] text-white'
                  : 'border-transparent text-slate-400 hover:bg-[#161c28] hover:text-slate-200')
              }
            >
              <Icon className="h-4 w-4" />
              <span className="flex-1">{item.label}</span>
            </a>
          );
        })}
      </nav>

      <div className="border-t border-[#252f40] p-3">
        <MonitoringToggle running={running} liveWs={liveWs} onControl={onControl} />
        <a
          href="https://zerokun265.com"
          target="_blank"
          rel="noreferrer"
          className="mt-3 flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-slate-500 transition hover:text-slate-300"
        >
          <BarChart3 className="h-3.5 w-3.5" />
          Credits
        </a>
      </div>
    </aside>
  );
}

function MonitoringToggle({ running, liveWs, onControl }) {
  const [busy, setBusy] = useState(false);
  const label = running ? 'Monitoring on' : 'Monitoring paused';
  const dot = liveWs === 'open' ? 'bg-emerald-400' : liveWs === 'connecting' ? 'bg-amber-400' : 'bg-rose-400';

  return (
    <div className="space-y-2 rounded-lg border border-[#252f40] bg-[#141922] p-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${dot}`} />
          <span className="text-xs text-slate-300">{label}</span>
        </div>
        <span
          className={
            'rounded px-1.5 py-0.5 text-[10px] font-semibold ' +
            (running ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/60' : 'bg-rose-950 text-rose-300 border border-rose-700/60')
          }
        >
          {running ? 'LIVE' : 'PAUSED'}
        </span>
      </div>
      <button
        onClick={async () => {
          if (busy) return;
          setBusy(true);
          try {
            const res = await api.setControl(running ? 'pause' : 'resume');
            if (res) onControl?.(res);
          } catch {}
          setTimeout(() => setBusy(false), 400);
        }}
        className={'btn w-full justify-center ' + (running ? 'btn-danger' : 'btn-primary')}
      >
        {running ? 'Pause monitoring' : 'Resume monitoring'}
      </button>
    </div>
  );
}

function TopBar({ wsStatus, control, config }) {
  const reads = control?.reads ?? control?.stats?.reads ?? 0;
  const last = control?.lastReadAt ?? control?.stats?.lastReadAt ?? null;
  const lastError = control?.lastError ?? control?.stats?.lastError ?? null;
  const threshold = config?.pcActiveThresholdWatts ?? 35;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#252f40] bg-[#0f131b] px-5 py-2.5">
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
        <span>
          {reads} reads{last ? ` · last read ${new Date(last).toLocaleTimeString()}` : ''}
        </span>
        <span className="text-slate-600">|</span>
        <span>PC-on threshold: <strong className="font-medium text-slate-200">{threshold}W</strong></span>
        {lastError && (
          <span className="rounded border border-rose-700 bg-rose-950 px-2 py-0.5 text-rose-300">
            apcupsd: {lastError}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2 text-xs">
        <StatusPill label="WS" ok={wsStatus === 'open'} connecting={wsStatus === 'connecting'} />
      </div>
    </div>
  );
}

function StatusPill({ label, ok, connecting }) {
  const tone = ok
    ? 'border-emerald-800 bg-emerald-950/70 text-emerald-300'
    : connecting
      ? 'border-amber-800 bg-amber-950/70 text-amber-300'
      : 'border-rose-800 bg-rose-950/70 text-rose-300';
  const dot = ok ? 'bg-emerald-400' : connecting ? 'bg-amber-400' : 'bg-rose-400';
  return (
    <span className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 ${tone}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  );
}
