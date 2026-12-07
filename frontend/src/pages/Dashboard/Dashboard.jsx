import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactGridLayout, { WidthProvider } from 'react-grid-layout';
import { Lock, Plus, RotateCcw, Unlock } from 'lucide-react';
import { api } from '../../api';
import {
  getLatest,
  getOldestTs,
  seedSamples,
  setWindowMs,
  subscribe,
} from '../../lib/liveStore';
import {
  METRICS,
  WIDGET_TYPES,
  findNextPosition,
  makeWidget,
  normalizeWidgets,
} from '../../lib/widgets';
import { Cell } from './WidgetGrid.jsx';
import { renderContent } from './render.jsx';
import WidgetModal from './WidgetModal.jsx';

const GridLayout = WidthProvider(ReactGridLayout);

const LIVE_WINDOWS = [
  { label: '1m', ms: 60_000 },
  { label: '5m', ms: 300_000 },
  { label: '15m', ms: 900_000 },
  { label: '1h', ms: 3_600_000 },
];

function toLayoutItems(list) {
  return list.map((w) => {
    const t = WIDGET_TYPES[w.type] || WIDGET_TYPES.stat;
    return {
      i: w.id,
      x: w.x ?? 0,
      y: w.y ?? 0,
      w: w.w ?? t.defaultW,
      h: w.h ?? t.defaultH,
      minW: t.minW ?? 2,
      minH: t.minH ?? 2,
    };
  });
}

export default function Dashboard({ config }) {
  const [widgets, setWidgets] = useState(null);
  const [locked, setLocked] = useState(false);
  const [liveWindow, setLiveWindow] = useState('15m');
  const [, setTick] = useState(0);
  const [latest, setLatest] = useState(() => getLatest());
  const [summary, setSummary] = useState(null);
  const [modalState, setModalState] = useState(null);
  const [loadError, setLoadError] = useState('');
  const saveTimerRef = useRef(null);

  useEffect(
    () =>
      subscribe(() => {
        setLatest(getLatest());
        setTick((t) => t + 1);
      }),
    [],
  );

  useEffect(() => {
    let cancelled = false;
    api
      .getWidgets()
      .then((list) => {
        if (cancelled) return;
        const raw = Array.isArray(list) ? list : [];
        const clean = normalizeWidgets(raw);
        setWidgets(clean);
        setLoadError('');
        if (JSON.stringify(clean) !== JSON.stringify(raw)) {
          api.setWidgets(clean).catch(() => {});
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err?.message || 'Failed to load widgets');
        setWidgets([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadSummary = () => {
      api
        .getSummary()
        .then((res) => {
          if (!cancelled && res) setSummary(res);
        })
        .catch(() => {});
    };
    loadSummary();
    const id = setInterval(loadSummary, 5000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [config?.pcActiveThresholdWatts, config?.electricityPricePerKWh, config?.currencySymbol]);

  useEffect(() => {
    if (config?.dashboardLiveWindowMs) {
      const found = LIVE_WINDOWS.find((w) => w.ms === Number(config.dashboardLiveWindowMs));
      if (found) setLiveWindow(found.label);
    }
  }, [config?.dashboardLiveWindowMs]);

  useEffect(() => {
    const ms = LIVE_WINDOWS.find((w) => w.label === liveWindow)?.ms;
    if (!ms) return;
    setWindowMs(ms);
    const oldest = getOldestTs();
    const neededFrom = Date.now() - ms;
    if (!oldest || oldest > neededFrom + 15_000) {
      api
        .getTelemetry({ tier: 'raw', from: neededFrom, limit: 10000 })
        .then((res) => {
          if (Array.isArray(res?.rows) && res.rows.length > 0) {
            seedSamples(res.rows);
          }
        })
        .catch(() => {});
    }
  }, [liveWindow]);

  const persistDebounced = useCallback((nextList) => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      api.setWidgets(nextList).catch(() => {});
    }, 180);
  }, []);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const removeWidget = useCallback((id) => {
    setWidgets((prev) => {
      const next = (prev || []).filter((w) => w.id !== id);
      api.setWidgets(next).catch(() => {});
      return next;
    });
  }, []);

  // Functional state update guarantees we never read a stale widgets ref when RGL fires
  // onLayoutChange synchronously inside componentDidUpdate after adding/removing widgets.
  const handleLayoutChange = useCallback(
    (newLayout) => {
      setWidgets((current) => {
        if (!current || current.length === 0) return current;
        const byId = new Map(newLayout.map((cell) => [cell.i, cell]));
        let changed = false;
        const merged = current.map((w) => {
          const cell = byId.get(w.id);
          if (!cell) return w;
          if (w.x === cell.x && w.y === cell.y && w.w === cell.w && w.h === cell.h) return w;
          changed = true;
          return { ...w, x: cell.x, y: cell.y, w: cell.w, h: cell.h };
        });
        if (!changed) return current;
        persistDebounced(merged);
        return merged;
      });
    },
    [persistDebounced],
  );

  const handleSaveModal = (payload) => {
    if (!modalState) return;
    if (modalState.mode === 'add') {
      setWidgets((prev) => {
        const current = prev || [];
        const t = WIDGET_TYPES[payload.type] || WIDGET_TYPES.stat;
        const slot = findNextPosition(current, t.defaultW, t.defaultH, 12);
        const w = makeWidget(payload.type, { ...payload, x: slot.x, y: slot.y });
        const next = [...current, w];
        api.setWidgets(next).catch(() => {});
        return next;
      });
    } else if (modalState.mode === 'edit' && modalState.widget) {
      const targetId = modalState.widget.id;
      setWidgets((prev) => {
        const next = (prev || []).map((w) => (w.id === targetId ? { ...w, ...payload } : w));
        api.setWidgets(next).catch(() => {});
        return next;
      });
    }
    setModalState(null);
  };

  const handleResetLayout = async () => {
    try {
      const defs = await api.resetWidgets();
      if (Array.isArray(defs)) setWidgets(normalizeWidgets(defs));
    } catch {}
  };

  const layout = useMemo(() => (widgets ? toLayoutItems(widgets) : []), [widgets]);

  if (!widgets) return <EmptyState label="Loading dashboard…" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg border border-[#252f40] bg-[#141922] p-0.5 text-sm">
            {LIVE_WINDOWS.map((w) => (
              <button
                key={w.label}
                onClick={() => setLiveWindow(w.label)}
                className={
                  'rounded-md px-3 py-1.5 text-xs font-medium transition ' +
                  (liveWindow === w.label ? 'bg-[#252f40] text-white' : 'text-slate-400 hover:text-slate-200')
                }
              >
                {w.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500">
            live window · {!locked ? 'drag headers or corners to arrange' : 'layout locked'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setLocked((v) => !v)}
            className={'btn ' + (!locked ? 'border-blue-600/70 bg-blue-950/60 text-blue-200' : '')}
            title={locked ? 'Unlock to drag, resize, edit or remove widgets' : 'Lock layout'}
          >
            {locked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
            {locked ? 'Layout locked' : 'Editable'}
          </button>
          <button onClick={handleResetLayout} className="btn" title="Restore default dashboard widgets">
            <RotateCcw className="h-4 w-4" />
            Reset layout
          </button>
          <button onClick={() => setModalState({ mode: 'add' })} className="btn btn-primary">
            <Plus className="h-4 w-4" />
            Add widget
          </button>
        </div>
      </div>

      {loadError ? (
        <EmptyState label={`Dashboard unavailable: ${loadError}`} />
      ) : widgets.length === 0 ? (
        <EmptyState label="No widgets configured. Click Add widget or Reset layout to get started." />
      ) : (
        <GridLayout
          className="rag"
          cols={12}
          rowHeight={56}
          margin={[12, 12]}
          compactType="vertical"
          isDraggable={!locked}
          isResizable={!locked}
          isBounded={true}
          layout={layout}
          autoSize={true}
          draggableHandle=".rag-draghandle"
          onLayoutChange={handleLayoutChange}
        >
          {widgets.map((w) => (
            <Cell
              key={w.id}
              widget={w}
              locked={locked}
              onEdit={(widget) => setModalState({ mode: 'edit', widget })}
              onRemove={removeWidget}
            >
              {renderContent(w, METRICS, latest, { config, summary })}
            </Cell>
          ))}
        </GridLayout>
      )}

      {modalState && (
        <WidgetModal
          initialWidget={modalState.mode === 'edit' ? modalState.widget : null}
          onSave={handleSaveModal}
          onClose={() => setModalState(null)}
        />
      )}
    </div>
  );
}

function EmptyState({ label }) {
  return <div className="card py-16 text-center text-sm text-slate-400">{label}</div>;
}
