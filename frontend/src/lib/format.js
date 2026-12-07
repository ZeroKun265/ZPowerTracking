import { format } from 'date-fns';

/** Format a number with fixed decimals and locale grouping. */
export function fmt(v, decimals = 0) {
  if (v == null || v === '' || Number.isNaN(Number(v))) return '—';
  return Number(v).toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** Cost with the configured currency symbol. */
export function fmtCost(v, symbol = '$', decimals = 2) {
  const sym = symbol || '$';
  if (v == null || Number.isNaN(Number(v))) return `${sym}—`;
  return `${sym}${fmt(v, decimals)}`;
}

/** Seconds -> human string, e.g. "2h 3m 4s". */
export function fmtDuration(totalSeconds) {
  if (totalSeconds == null || !isFinite(totalSeconds) || totalSeconds < 0) return '0s';
  const s = Math.floor(totalSeconds);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  if (sec || parts.length === 0) parts.push(`${sec}s`);
  return parts.join(' ');
}

/** ms -> "MMM d, yyyy HH:mm:ss". */
export function fmtDateTime(ms) {
  if (!ms) return '—';
  return format(new Date(ms), 'MMM d, yyyy HH:mm:ss');
}

/** ms -> "HH:mm:ss". */
export function fmtTime(ms) {
  if (!ms) return '';
  return format(new Date(ms), 'HH:mm:ss');
}

/** Adaptive time label for chart x-axes based on total chart time span. */
export function fmtAxisTime(ms, spanMs = 0) {
  if (!ms) return '';
  const d = new Date(ms);
  if (spanMs <= 2 * 3_600_000) return format(d, 'HH:mm:ss');
  if (spanMs <= 36 * 3_600_000) return format(d, 'HH:mm');
  if (spanMs <= 10 * 86_400_000) return format(d, 'MMM d HH:mm');
  return format(d, 'MMM d');
}

/** ms -> short relative label, e.g. "just now", "3m ago". */
export function fmtRelative(ms, now = Date.now()) {
  const diff = now - ms;
  if (diff < 4000) return 'just now';
  if (diff < 60000) return `${Math.round(diff / 1000)}s ago`;
  if (diff < 3600000) return `${Math.round(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.round(diff / 3600000)}h ago`;
  return `${Math.round(diff / 86400000)}d ago`;
}

/** Format a duration bucket like a rollup bucket_start ts. */
export function fmtBucket(tier, ms) {
  if (!ms) return '';
  const d = new Date(ms);
  switch (tier) {
    case 'hourly':
      return format(d, 'MMM d HH:00');
    case 'daily':
      return format(d, 'MMM d, yyyy');
    case 'weekly':
      return format(d, 'MMM d, yyyy');
    case 'monthly':
      return format(d, 'MMMM yyyy');
    default:
      return format(d, 'MMM d, HH:mm:ss');
  }
}
