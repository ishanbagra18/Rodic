import { useState } from 'react';
import { formatChainage, formatRange } from '../lib/chainage';

export interface StripSegment {
  startM: number;
  endM: number;
  status: 'APPROVED' | 'UNDER_INSPECTION' | 'REJECTED' | 'NOT_STARTED';
}

export interface StripLayer {
  layerId: number;
  layerName: string;
  seq: number;
  segments: StripSegment[];
}

const COLORS: Record<StripSegment['status'], string> = {
  APPROVED: '#10b981',
  UNDER_INSPECTION: '#f59e0b',
  REJECTED: '#ef4444',
  NOT_STARTED: '#cbd5e1',
};

export function StripView({
  pkgStartM,
  pkgEndM,
  layers,
  onSelectSegment,
}: {
  pkgStartM: number;
  pkgEndM: number;
  layers: StripLayer[];
  onSelectSegment: (layerId: number, layerName: string, seg: StripSegment) => void;
}) {
  const [viewStart, setViewStart] = useState(pkgStartM);
  const [viewEnd, setViewEnd] = useState(pkgEndM);

  // BC on top, Embankment at the bottom
  const orderedLayers = [...layers].sort((a, b) => b.seq - a.seq);

  const leftPad = 110;
  const rightPad = 24;
  const topPad = 24;
  const rowHeight = 32;
  const barHeight = 22;
  const plotWidth = 860;
  const svgWidth = leftPad + plotWidth + rightPad;
  const svgHeight = topPad + orderedLayers.length * rowHeight + 24;

  const span = Math.max(1, viewEnd - viewStart);
  const toX = (m: number) => leftPad + ((m - viewStart) / span) * plotWidth;

  // Gridlines every 1 km (or 500 m when zoomed <= 5 km)
  const step = span <= 5000 ? 500 : 1000;
  const gridTicks: number[] = [];
  const firstTick = Math.ceil(viewStart / step) * step;
  for (let m = firstTick; m <= viewEnd; m += step) {
    gridTicks.push(m);
  }

  return (
    <div className="space-y-3">
      {/* Zoom controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-slate-600">Range:</span>
          <button
            type="button"
            onClick={() => {
              setViewStart(pkgStartM);
              setViewEnd(pkgEndM);
            }}
            className={`px-2.5 py-1 rounded border ${
              viewStart === pkgStartM && viewEnd === pkgEndM
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300'
            }`}
          >
            Full ({formatRange(pkgStartM, pkgEndM)})
          </button>
          <button
            type="button"
            onClick={() => {
              setViewStart(8000);
              setViewEnd(14000);
            }}
            className={`px-2.5 py-1 rounded border ${
              viewStart === 8000 && viewEnd === 14000
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300'
            }`}
          >
            8+000 – 14+000
          </button>
          <button
            type="button"
            onClick={() => {
              setViewStart(9500);
              setViewEnd(12000);
            }}
            className={`px-2.5 py-1 rounded border ${
              viewStart === 9500 && viewEnd === 12000
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300'
            }`}
          >
            9+500 – 12+000
          </button>
        </div>
        <div className="flex items-center gap-3 text-slate-600">
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded-sm bg-emerald-500 inline-block" /> Approved
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded-sm bg-amber-500 inline-block" /> Under Inspection
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded-sm bg-rose-500 inline-block" /> Rejected
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded-sm bg-slate-300 inline-block" /> Not Started
          </span>
        </div>
      </div>

      <div className="overflow-x-auto border border-slate-200 rounded-lg bg-white p-2">
        <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} className="w-full min-w-[720px]">
          <defs>
            <clipPath id="strip-plot-clip">
              <rect x={leftPad} y={topPad - 4} width={plotWidth} height={svgHeight - topPad} />
            </clipPath>
          </defs>

          {/* Gridlines */}
          {gridTicks.map((tick) => {
            const x = toX(tick);
            return (
              <g key={tick}>
                <line
                  x1={x}
                  y1={topPad - 4}
                  x2={x}
                  y2={topPad + orderedLayers.length * rowHeight}
                  stroke="#e2e8f0"
                  strokeDasharray="3 3"
                />
                <text
                  x={x}
                  y={topPad + orderedLayers.length * rowHeight + 14}
                  fontSize={10}
                  fill="#64748b"
                  textAnchor="middle"
                >
                  {formatChainage(tick)}
                </text>
              </g>
            );
          })}

          {/* Layer rows */}
          {orderedLayers.map((layer, idx) => {
            const y = topPad + idx * rowHeight;
            return (
              <g key={layer.layerId}>
                <text
                  x={leftPad - 10}
                  y={y + barHeight / 2 + 4}
                  fontSize={12}
                  fontWeight={600}
                  fill="#1e293b"
                  textAnchor="end"
                >
                  {layer.layerName}
                </text>
                <g clipPath="url(#strip-plot-clip)">
                  {layer.segments.map((seg, sIdx) => {
                    if (seg.endM <= viewStart || seg.startM >= viewEnd) return null;
                    const s = Math.max(seg.startM, viewStart);
                    const e = Math.min(seg.endM, viewEnd);
                    const x = toX(s);
                    const w = Math.max(2, toX(e) - x);
                    return (
                      <rect
                        key={sIdx}
                        x={x}
                        y={y}
                        width={w}
                        height={barHeight}
                        fill={COLORS[seg.status]}
                        stroke="#ffffff"
                        strokeWidth={0.6}
                        className="cursor-pointer hover:opacity-80 transition-opacity"
                        onClick={() => onSelectSegment(layer.layerId, layer.layerName, seg)}
                      >
                        <title>
                          {layer.layerName}: {formatRange(seg.startM, seg.endM)} ({seg.status})
                        </title>
                      </rect>
                    );
                  })}
                </g>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
