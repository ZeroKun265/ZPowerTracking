import { useState } from 'react';
import { X } from 'lucide-react';
import {
  CHART_PRESETS,
  METRICS,
  METRIC_CATEGORIES,
  METRIC_KEYS,
  WIDGET_TYPES,
  hasMetricPicker,
} from '../../lib/widgets';

export default function WidgetModal({ initialWidget, onSave, onClose }) {
  const isEdit = Boolean(initialWidget);
  const [type, setType] = useState(initialWidget?.type || 'stat');
  const [metric, setMetric] = useState(initialWidget?.metric || 'watts');
  const [series1, setSeries1] = useState(initialWidget?.series?.[0] || 'watts');
  const [series2, setSeries2] = useState(initialWidget?.series?.[1] || '');
  const [title, setTitle] = useState(
    initialWidget?.title ||
      (initialWidget?.type === 'chart' ? 'Power & Load' : METRICS.watts.label),
  );
  const [titleEdited, setTitleEdited] = useState(isEdit);

  const handleTypeChange = (nextType) => {
    setType(nextType);
    if (!titleEdited) {
      if (nextType === 'chart') {
        const m1 = METRICS[series1]?.label || 'Chart';
        const m2 = series2 && METRICS[series2]?.label;
        setTitle(m2 ? `${m1} & ${m2}` : m1);
      } else if (hasMetricPicker(nextType)) {
        setTitle(METRICS[metric]?.label || WIDGET_TYPES[nextType].label);
      } else {
        setTitle(WIDGET_TYPES[nextType].label);
      }
    }
  };

  const handleMetricChange = (nextMetric) => {
    setMetric(nextMetric);
    if (!titleEdited && hasMetricPicker(type)) {
      setTitle(METRICS[nextMetric]?.label || nextMetric);
    }
  };

  const applyChartPreset = (preset) => {
    setSeries1(preset.series[0]);
    setSeries2(preset.series[1] || '');
    if (!titleEdited) setTitle(preset.title);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const t = WIDGET_TYPES[type] || WIDGET_TYPES.stat;
    const cleanTitle = title.trim() || t.label;
    const payload = {
      type,
      title: cleanTitle,
    };
    if (type === 'chart') {
      payload.series = [series1, series2].filter(Boolean);
      if (payload.series.length === 0) payload.series = ['watts'];
    } else if (hasMetricPicker(type)) {
      payload.metric = metric;
    }
    onSave(payload);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="card w-full max-w-lg overflow-hidden border border-[#324056] bg-[#141922] shadow-2xl">
        <div className="panel-header flex items-center justify-between px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-100">
            {isEdit ? 'Configure widget' : 'Add dashboard widget'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-[#252f40] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {!isEdit && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-400">Widget type</label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {Object.entries(WIDGET_TYPES).map(([k, def]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => handleTypeChange(k)}
                    className={
                      'rounded-lg border p-2.5 text-left transition ' +
                      (type === k
                        ? 'border-blue-500 bg-blue-950/60 text-white'
                        : 'border-[#252f40] bg-[#1b2230] text-slate-300 hover:border-[#3c4c68]')
                    }
                  >
                    <div className="text-xs font-semibold">{def.label}</div>
                    <div className="mt-0.5 text-[10px] leading-snug text-slate-400">{def.description}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {hasMetricPicker(type) && (
            <div className="field">
              <label htmlFor="widget-metric">Metric</label>
              <select
                id="widget-metric"
                value={metric}
                onChange={(e) => handleMetricChange(e.target.value)}
                className="input"
              >
                {METRIC_CATEGORIES.map((cat) => (
                  <optgroup key={cat} label={cat}>
                    {METRIC_KEYS.filter((k) => METRICS[k].category === cat).map((k) => (
                      <option key={k} value={k}>
                        {METRICS[k].label}
                        {METRICS[k].unit ? ` (${METRICS[k].unit})` : ''}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
          )}

          {type === 'chart' && (
            <div className="space-y-3">
              <div>
                <div className="mb-1.5 text-xs font-medium text-slate-400">Quick presets</div>
                <div className="flex flex-wrap gap-1.5">
                  {CHART_PRESETS.map((p) => (
                    <button
                      key={p.title}
                      type="button"
                      onClick={() => applyChartPreset(p)}
                      className="btn btn-sm"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="field">
                  <label htmlFor="series-1">Primary series (left axis)</label>
                  <select
                    id="series-1"
                    value={series1}
                    onChange={(e) => setSeries1(e.target.value)}
                    className="input"
                  >
                    {METRIC_KEYS.map((k) => (
                      <option key={k} value={k}>
                        {METRICS[k].label}
                        {METRICS[k].unit ? ` (${METRICS[k].unit})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="series-2">Secondary series (right axis)</label>
                  <select
                    id="series-2"
                    value={series2}
                    onChange={(e) => setSeries2(e.target.value)}
                    className="input"
                  >
                    <option value="">None</option>
                    {METRIC_KEYS.map((k) => (
                      <option key={k} value={k}>
                        {METRICS[k].label}
                        {METRICS[k].unit ? ` (${METRICS[k].unit})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          <div className="field">
            <label htmlFor="widget-title">Title</label>
            <input
              id="widget-title"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setTitleEdited(true);
              }}
              className="input"
              placeholder="Widget title"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="btn">
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              {isEdit ? 'Save changes' : 'Add widget'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
