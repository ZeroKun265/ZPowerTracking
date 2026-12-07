import { forwardRef } from 'react';
import { GripVertical, SlidersHorizontal, X } from 'lucide-react';

// Wraps each grid cell in a solid telemetry panel. Forwards ref and RGL drag/resize props + handle children.
export const Cell = forwardRef(function Cell(
  { className = '', style, children, widget, locked, onEdit, onRemove, ...rest },
  ref,
) {
  return (
    <div
      ref={ref}
      {...rest}
      className={['card flex flex-col relative overflow-hidden', className].filter(Boolean).join(' ')}
      style={style}
    >
      <div
        className={
          'panel-header flex items-center justify-between gap-2 px-3 py-2 select-none ' +
          (!locked ? 'rag-draghandle cursor-grab active:cursor-grabbing' : '')
        }
      >
        <div className="flex min-w-0 items-center gap-1.5">
          {!locked && <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-500" />}
          <span className="truncate text-xs font-semibold tracking-wide text-slate-200">{widget.title}</span>
        </div>
        {!locked && (
          <div
            className="flex shrink-0 items-center gap-1"
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onEdit?.(widget);
              }}
              title="Configure widget"
              className="flex h-6 w-6 items-center justify-center rounded text-slate-400 transition hover:bg-[#252f40] hover:text-white"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemove?.(widget.id);
              }}
              title="Remove widget"
              className="flex h-6 w-6 items-center justify-center rounded text-slate-400 transition hover:bg-rose-950 hover:text-rose-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
      {children}
    </div>
  );
});
