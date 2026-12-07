import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const DEFAULTS = {
  // --- apcupsd connection ---
  apcupsSource: 'auto', // 'auto' | 'nis' | 'apcaccess'
  apcupsHost: '127.0.0.1',
  apcupsPort: 3551,
  // --- polling ---
  pollIntervalMs: 1000,
  // --- storage / retention ---
  rawRetentionDays: 1, // high-res retention window (days)
  // --- compaction rollup tiers ---
  compaction: {
    hourly: true,
    daily: true,
    weekly: true,
    monthly: true,
  },
  // --- energy / cost ---
  electricityPricePerKWh: 0.3,
  currencySymbol: '$',
  // --- PC uptime detection ---
  pcActiveThresholdWatts: 35,
  // --- dashboard ---
  dashboardLiveWindowMs: 900000, // 15m
  // --- lifecycle ---
  monitoring: {
    running: true,
  },
  // --- server ---
  apiPort: 3001,
  httpPort: 3000,
};

const KNOWN_KEYS = new Set(Object.keys(DEFAULTS));

/** Deep-merge a loaded config onto defaults (adds missing keys, drops obsolete ones like alarm). */
function mergeWithDefaults(loaded) {
  const out = structuredClone(DEFAULTS);
  if (loaded && typeof loaded === 'object') {
    for (const key of Object.keys(loaded)) {
      if (!KNOWN_KEYS.has(key)) continue;
      if (
        key === 'compaction' &&
        loaded.compaction &&
        typeof loaded.compaction === 'object'
      ) {
        out.compaction = { ...DEFAULTS.compaction, ...loaded.compaction };
      } else if (
        key === 'monitoring' &&
        loaded.monitoring &&
        typeof loaded.monitoring === 'object'
      ) {
        out.monitoring = { ...DEFAULTS.monitoring, ...loaded.monitoring };
      } else {
        out[key] = loaded[key];
      }
    }
  }

  // Normalize numeric & string fields so settings stay consistent everywhere.
  out.apcupsPort = Math.max(1, Math.min(65535, Math.round(Number(out.apcupsPort) || DEFAULTS.apcupsPort)));
  out.pollIntervalMs = Math.max(200, Math.round(Number(out.pollIntervalMs) || DEFAULTS.pollIntervalMs));
  out.rawRetentionDays = Math.max(1, Number(out.rawRetentionDays) || DEFAULTS.rawRetentionDays);
  out.electricityPricePerKWh = Math.max(0, Number(out.electricityPricePerKWh ?? DEFAULTS.electricityPricePerKWh) || 0);
  out.pcActiveThresholdWatts = Math.max(0, Number(out.pcActiveThresholdWatts ?? DEFAULTS.pcActiveThresholdWatts) || 0);
  out.dashboardLiveWindowMs = Math.max(60_000, Number(out.dashboardLiveWindowMs) || DEFAULTS.dashboardLiveWindowMs);
  const sym = typeof out.currencySymbol === 'string' ? out.currencySymbol.trim() : '';
  out.currencySymbol = sym ? sym.slice(0, 5) : DEFAULTS.currencySymbol;

  return out;
}

let configPath = path.join(ROOT, 'data', 'config.json');
let config = null;

export function setConfigPath(p) {
  configPath = path.resolve(p);
}

export function loadConfig() {
  let loaded = null;
  try {
    if (fs.existsSync(configPath)) {
      loaded = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    }
  } catch (err) {
    console.warn('[config] Could not read config.json:', err.message);
    loaded = null;
  }
  config = mergeWithDefaults(loaded);
  // Persist normalized config synchronously on boot so defaults land on disk immediately.
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return config;
}

export function getConfig() {
  if (!config) loadConfig();
  return config;
}

export async function saveConfig(newConfig) {
  const merged = mergeWithDefaults(newConfig || getConfig());
  config = merged;
  await fs.promises.mkdir(path.dirname(configPath), { recursive: true });
  await fs.promises.writeFile(configPath, JSON.stringify(merged, null, 2));
  return config;
}

/** Apply partial config changes and persist. */
export async function updateConfig(partial) {
  const current = getConfig();
  const updated = mergeWithDefaults({ ...current, ...partial });
  return saveConfig(updated);
}

export { DEFAULTS, configPath };
