import { useMemo } from 'react';
import {
  Chart as ChartJS,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
  Legend,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import { fmtAxisTime, fmtDateTime } from '../lib/format';

ChartJS.register(LinearScale, LineElement, PointElement, Tooltip, Legend);

// `datasets`: array of { label, data: [{x,y}], borderColor, yAxisID, fill }
// x values are epoch ms; rendered on a numeric time axis with adaptive tick labels.
export default function LineChart({ datasets, height = 220 }) {
  const { spanMs, hasY2, yLabel, y2Label } = useMemo(() => {
    let minX = Infinity;
    let maxX = -Infinity;
    let usesY2 = false;
    let leftLabel = '';
    let rightLabel = '';

    for (const d of datasets) {
      if (d.yAxisID === 'y2') {
        usesY2 = true;
        if (!rightLabel && d.unit) rightLabel = d.unit;
      } else if (!leftLabel && d.unit) {
        leftLabel = d.unit;
      }
      for (const p of d.data || []) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
      }
    }

    return {
      spanMs: isFinite(minX) && isFinite(maxX) ? Math.max(0, maxX - minX) : 0,
      hasY2: usesY2,
      yLabel: leftLabel,
      y2Label: rightLabel,
    };
  }, [datasets]);

  const data = useMemo(
    () => ({
      datasets: datasets.map((d) => ({
        label: d.label,
        data: d.data || [],
        borderColor: d.borderColor,
        backgroundColor: d.backgroundColor || d.borderColor,
        yAxisID: d.yAxisID || 'y',
        fill: !!d.fill,
        tension: 0.25,
        borderWidth: 2,
        pointRadius: (d.data?.length || 0) <= 30 ? 2 : 0,
        pointHoverRadius: 4,
      })),
    }),
    [datasets],
  );

  const options = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'top',
          labels: { color: '#c6d3e5', boxWidth: 12, boxHeight: 3, padding: 12, usePointStyle: false },
        },
        tooltip: {
          callbacks: {
            title: (items) => (items?.[0]?.parsed?.x ? fmtDateTime(items[0].parsed.x) : ''),
            label: (ctx) => `${ctx.dataset.label}: ${ctx.formattedValue}`,
          },
        },
      },
      scales: {
        x: {
          type: 'linear',
          ticks: {
            color: '#8fa2bd',
            maxTicksLimit: 7,
            callback: (v) => fmtAxisTime(v, spanMs),
          },
          grid: { color: 'rgba(255,255,255,0.06)' },
        },
        y: {
          position: 'left',
          title: yLabel ? { display: true, text: yLabel, color: '#8fa2bd' } : { display: false },
          ticks: { color: '#8fa2bd' },
          grid: { color: 'rgba(255,255,255,0.06)' },
          beginAtZero: false,
        },
        y2: {
          display: hasY2,
          position: 'right',
          title: y2Label ? { display: true, text: y2Label, color: '#8fa2bd' } : { display: false },
          grid: { drawOnChartArea: false },
          ticks: { color: '#8fa2bd' },
          beginAtZero: false,
        },
      },
    }),
    [spanMs, hasY2, yLabel, y2Label],
  );

  return (
    <div className="relative h-full w-full" style={height === '100%' ? undefined : { height }}>
      <Line data={data} options={options} />
    </div>
  );
}
