// Definitions for all UPS metrics, widget types, chart presets, and layout helpers.

export const METRICS = {
  // Power & Load
  watts: { label: 'Power Draw', unit: 'W', decimals: 0, color: '#3b82f6', kind: 'watts', max: null, category: 'Power & Load' },
  loadpct: { label: 'UPS Load', unit: '%', decimals: 0, color: '#10b981', kind: 'pct', min: 0, max: 100, category: 'Power & Load' },
  nominalpower: { label: 'Rated Capacity', unit: 'W', decimals: 0, color: '#6366f1', kind: 'watts', max: null, category: 'Power & Load' },

  // Voltage & Frequency
  linev: { label: 'Line Voltage', unit: 'V', decimals: 1, color: '#f59e0b', kind: 'linev', min: 180, max: 260, category: 'Voltage & Frequency' },
  outputv: { label: 'Output Voltage', unit: 'V', decimals: 1, color: '#8b5cf6', kind: 'linev', min: 180, max: 260, category: 'Voltage & Frequency' },
  battv: { label: 'Battery Voltage', unit: 'V', decimals: 1, color: '#ef4444', kind: 'battv', min: 18, max: 30, category: 'Voltage & Frequency' },
  linefreq: { label: 'Line Frequency', unit: 'Hz', decimals: 1, color: '#14b8a6', kind: 'freq', min: 45, max: 65, category: 'Voltage & Frequency' },

  // Battery & Runtime
  bcharge: { label: 'Battery Capacity', unit: '%', decimals: 0, color: '#06b6d4', kind: 'pct', min: 0, max: 100, category: 'Battery & Runtime' },
  timeleft: { label: 'Runtime Left', unit: 'min', decimals: 0, color: '#ec4899', kind: 'minutes', min: 0, max: 120, category: 'Battery & Runtime' },
  tonbatt: { label: 'Time on Battery', unit: 's', decimals: 0, color: '#dc2626', kind: 'seconds', min: 0, max: 600, category: 'Battery & Runtime' },
  cumonbatt: { label: 'Cumulative on Battery', unit: 's', decimals: 0, color: '#b91c1c', kind: 'seconds', min: 0, max: 3600, category: 'Battery & Runtime' },
  numxfers: { label: 'Transfer Count', unit: '', decimals: 0, color: '#f97316', kind: 'count', min: 0, max: 10, category: 'Battery & Runtime' },

  // Environment
  interm: { label: 'Internal Temp', unit: '°C', decimals: 1, color: '#f43f5e', kind: 'temp', min: 0, max: 80, category: 'Environment' },
};

export const METRIC_KEYS = Object.keys(METRICS);

export const METRIC_CATEGORIES = ['Power & Load', 'Voltage & Frequency', 'Battery & Runtime', 'Environment'];

export const WIDGET_TYPES = {
  stat: { label: 'Stat Card', description: 'Live numeric reading with unit', defaultW: 3, defaultH: 3, minW: 2, minH: 2 },
  gauge: { label: 'Radial Gauge', description: 'Arc gauge with min/max scale', defaultW: 3, defaultH: 3, minW: 2, minH: 2 },
  chart: { label: 'Live Chart', description: 'Rolling multi-metric line chart', defaultW: 6, defaultH: 4, minW: 3, minH: 3 },
  pc_uptime: { label: 'PC Uptime', description: 'Active/Idle status & uptime vs threshold', defaultW: 3, defaultH: 3, minW: 3, minH: 2 },
  energy_cost: { label: 'Energy & Cost', description: "Today's kWh, cost & peak watts", defaultW: 3, defaultH: 3, minW: 3, minH: 2 },
  ups_health: { label: 'UPS Overview', description: 'Status, battery capacity, runtime & voltage', defaultW: 3, defaultH: 3, minW: 3, minH: 2 },
};

export const CHART_PRESETS = [
  { label: 'Power & Load (%)', title: 'Power & Load', series: ['watts', 'loadpct'] },
  { label: 'Line & Output Voltage (V)', title: 'Line & Output Voltage', series: ['linev', 'outputv'] },
  { label: 'Battery Capacity & Runtime', title: 'Battery Capacity & Runtime', series: ['bcharge', 'timeleft'] },
  { label: 'Power & Line Voltage', title: 'Power & Line Voltage', series: ['watts', 'linev'] },
];

export function hasMetricPicker(type) {
  return type === 'stat' || type === 'gauge';
}

export function makeWidget(type, overrides = {}) {
  const t = WIDGET_TYPES[type] || WIDGET_TYPES.stat;
  const base = {
    id: `w-${type}-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
    type,
    title: t.label,
    x: 0,
    y: 0,
    w: t.defaultW,
    h: t.defaultH,
  };
  if (type === 'chart') {
    base.series = ['watts', 'loadpct'];
    base.title = 'Power & Load';
  } else if (hasMetricPicker(type)) {
    const metric = overrides.metric && METRICS[overrides.metric] ? overrides.metric : 'watts';
    base.metric = metric;
    base.title = METRICS[metric].label;
  }
  return { ...base, ...overrides };
}

function collides(a, b) {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

/** Find the first collision-free (x, y) slot on a 12-column grid. */
export function findNextPosition(existing, w, h, cols = 12) {
  const safeW = Math.max(1, Math.min(cols, w));
  const safeH = Math.max(1, h);
  const items = existing.map((item) => ({
    x: Number.isFinite(Number(item.x)) ? Number(item.x) : 0,
    y: Number.isFinite(Number(item.y)) ? Number(item.y) : 0,
    w: Number.isFinite(Number(item.w)) ? Number(item.w) : 3,
    h: Number.isFinite(Number(item.h)) ? Number(item.h) : 3,
  }));

  const maxY = items.reduce((acc, it) => Math.max(acc, it.y + it.h), 0) + 10;
  for (let y = 0; y <= maxY; y++) {
    for (let x = 0; x <= cols - safeW; x++) {
      const candidate = { x, y, w: safeW, h: safeH };
      if (!items.some((it) => collides(candidate, it))) {
        return { x, y };
      }
    }
  }
  return { x: 0, y: maxY };
}

/** Repair missing/overlapping coordinates on load so widgets never stack on top of each other. */
export function normalizeWidgets(list, cols = 12) {
  if (!Array.isArray(list)) return [];
  const placed = [];
  for (const raw of list) {
    if (!raw || !raw.id || !raw.type) continue;
    const t = WIDGET_TYPES[raw.type] || WIDGET_TYPES.stat;
    const w = Math.max(t.minW || 2, Math.min(cols, Math.round(Number(raw.w) || t.defaultW)));
    const h = Math.max(t.minH || 2, Math.min(12, Math.round(Number(raw.h) || t.defaultH)));
    let x = Number.isFinite(Number(raw.x)) ? Math.max(0, Math.min(cols - w, Math.round(Number(raw.x)))) : null;
    let y = Number.isFinite(Number(raw.y)) ? Math.max(0, Math.round(Number(raw.y))) : null;

    const candidate = x != null && y != null ? { x, y, w, h } : null;
    if (!candidate || placed.some((p) => collides(candidate, p))) {
      const slot = findNextPosition(placed, w, h, cols);
      x = slot.x;
      y = slot.y;
    }
    placed.push({ ...raw, x, y, w, h });
  }
  return placed;
}
