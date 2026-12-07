// Semi-circular radial gauge that scales responsively inside its widget card.
import { fmt, fmtDuration } from '../lib/format';

function clamp01(n) {
  if (n == null || Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function resolveRange(metric, value, m, nominalPower) {
  if (metric === 'watts') {
    const max = nominalPower && nominalPower > 0 ? nominalPower : 900;
    return { min: 0, max, label: `0 — ${fmt(max, 0)} W` };
  }
  if (metric === 'linev' || metric === 'outputv') {
    const is120V = value != null && value > 0 && value < 160;
    const min = is120V ? 90 : 180;
    const max = is120V ? 140 : 260;
    return { min, max, label: `${min} — ${max} V` };
  }
  if (metric === 'battv') {
    const is12V = value != null && value > 0 && value < 18;
    const min = is12V ? 10 : 20;
    const max = is12V ? 15 : 30;
    return { min, max, label: `${min} — ${max} V` };
  }
  if (metric === 'linefreq') {
    return { min: 45, max: 65, label: '45 — 65 Hz' };
  }
  if (metric === 'timeleft') {
    const max = Math.max(60, Math.ceil(((value || 60) + 10) / 30) * 30);
    return { min: 0, max, label: `0 — ${max} min` };
  }
  const min = m?.min ?? 0;
  const max = m?.max ?? 100;
  return { min, max, label: `${min} — ${max}${m?.unit ? ` ${m.unit}` : ''}` };
}

export default function Gauge({ metric, value, metrics, nominalPower }) {
  const m = metrics[metric] || {};
  const { min, max, label: scaleInfo } = resolveRange(metric, value, m, nominalPower);
  const norm = value == null || Number.isNaN(value) ? 0 : clamp01((value - min) / (max - min || 1));

  // Fixed internal viewBox coordinates; CSS scales SVG smoothly to fit the card.
  const vw = 180;
  const vh = 108;
  const r = 68;
  const cx = vw / 2;
  const cy = 88;
  const circ = Math.PI * r;

  const showValue =
    value == null || Number.isNaN(value)
      ? '—'
      : metric === 'timeleft'
        ? fmtDuration(value * 60)
        : metric === 'tonbatt' || metric === 'cumonbatt'
          ? fmtDuration(value)
          : `${fmt(value, m.decimals ?? 0)}${m.unit ? ` ${m.unit}` : ''}`;

  return (
    <div className="flex h-full w-full flex-col items-center justify-center overflow-hidden px-2 py-1">
      <svg
        viewBox={`0 0 ${vw} ${vh}`}
        className="w-full max-w-[210px] max-h-[120px] shrink"
        preserveAspectRatio="xMidYMid meet"
      >
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke="rgba(255,255,255,0.09)"
          strokeWidth="14"
          strokeLinecap="round"
        />
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke={m.color || '#3b82f6'}
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={`${circ}`}
          strokeDashoffset={circ - norm * circ}
          style={{ transition: 'stroke-dashoffset 400ms ease' }}
        />
      </svg>
      <div className="-mt-6 text-center">
        <div className="text-xl font-semibold tabular-nums leading-tight" style={{ color: m.color || '#fff' }}>
          {showValue}
        </div>
        <div className="mt-0.5 text-[11px] text-slate-500">{scaleInfo}</div>
      </div>
    </div>
  );
}
