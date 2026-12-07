// Thin REST client. All paths are relative so this works both in Vite dev
// (proxied to the backend) and in production (served by the same Express origin).
const BASE = '';

async function request(method, path, body) {
  const opts = { method, headers: {} };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${path}`, opts);
  if (!res.ok) {
    let msg = `${res.status}`;
    try {
      const j = await res.json();
      if (j && j.error) msg = j.error;
    } catch {}
    throw new Error(msg);
  }
  if (res.status === 204) return null;
  return res.json();
}

export const api = {
  getConfig: () => request('GET', '/api/config'),
  saveConfig: (patch) => request('POST', '/api/config', patch),
  getWidgets: () => request('GET', '/api/widgets'),
  setWidgets: (list) => request('POST', '/api/widgets', list),
  resetWidgets: () => request('POST', '/api/widgets/reset'),
  upsertWidget: (w) => request('POST', '/api/widgets/upsert', w),
  removeWidget: (id) => request('POST', '/api/widgets/remove', { id }),
  getUps: () => request('GET', '/api/ups'),
  getSummary: () => request('GET', '/api/summary'),
  getControl: () => request('GET', '/api/control'),
  setControl: (action) => request('POST', '/api/control', { action }),
  getStatus: () => request('GET', '/api/status'),
  getTelemetry: (params) => request('GET', `/api/telemetry?${qs(params)}`),
  getAnalytics: (params) => request('GET', `/api/analytics?${qs(params)}`),
  getReports: (tier) => request('GET', `/api/reports?${qs({ tier })}`),
  exportReportsUrl: (tier, price) => `/api/reports/export?${qs({ tier, price })}`,
};

function qs(params) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') u.set(k, v);
  }
  return u.toString();
}
