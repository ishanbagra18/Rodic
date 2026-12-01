import React, { useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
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
  APPROVED: 'var(--status-approved-fill)',
  UNDER_INSPECTION: 'var(--status-inspection-fill)',
  REJECTED: 'var(--status-rejected-fill)',
  NOT_STARTED: 'var(--status-notstarted-fill)',
};

const STATUS_LABELS: Record<StripSegment['status'], string> = {
  APPROVED: 'Approved',
  UNDER_INSPECTION: 'Under Inspection',
  REJECTED: 'Returned / Rejected',
  NOT_STARTED: 'Not Started',
};

export function StripView({
  pkgStartM,
  pkgEndM,
  layers,
  onSelectSegment,
  svgRef,
  headerActions,
}: {
  pkgStartM: number;
  pkgEndM: number;
  layers: StripLayer[];
  onSelectSegment: (layerId: number, layerName: string, seg: StripSegment) => void;
  svgRef?: React.RefObject<SVGSVGElement>;
  headerActions?: React.ReactNode;
}) {
  const [viewStart, setViewStart] = useState(pkgStartM);
  const [viewEnd, setViewEnd] = useState(pkgEndM);
  const [hoverInfo, setHoverInfo] = useState<{
    x: number;
    y: number;
    layerName: string;
    seg: StripSegment;
  } | null>(null);

  const dragRef = useRef<{ startX: number; origStart: number; origEnd: number; moved: boolean } | null>(
    null,
  );
  const minimapDragRef = useRef<{ startX: number; origStart: number; origEnd: number } | null>(null);
  const localSvgRef = useRef<SVGSVGElement>(null);
  const activeSvgRef = svgRef ?? localSvgRef;

  useEffect(() => {
    setViewStart(pkgStartM);
    setViewEnd(pkgEndM);
  }, [pkgStartM, pkgEndM]);

  // BC on top, Embankment at the bottom
  const orderedLayers = [...layers].sort((a, b) => b.seq - a.seq);

  const leftPad = 112;
  const rightPad = 20;
  const rulerHeight = 32;
  const rowHeight = 30;
  const barHeight = 20;
  const plotWidth = 880;
  const svgWidth = leftPad + plotWidth + rightPad;
  const svgHeight = rulerHeight + orderedLayers.length * rowHeight + 12;

  const pkgSpan = Math.max(1, pkgEndM - pkgStartM);
  const span = Math.max(500, viewEnd - viewStart);
  const toX = (m: number) => leftPad + ((m - viewStart) / span) * plotWidth;

  const clampWindow = (s: number, e: number): [number, number] => {
    const w = Math.max(500, Math.min(pkgSpan, e - s));
    let ns = Math.max(pkgStartM, s);
    let ne = ns + w;
    if (ne > pkgEndM) {
      ne = pkgEndM;
      ns = Math.max(pkgStartM, ne - w);
    }
    return [Math.round(ns), Math.round(ne)];
  };

  const zoomBy = (factor: number, centerM = (viewStart + viewEnd) / 2) => {
    const newSpan = Math.max(500, Math.min(pkgSpan, span * factor));
    const ratio = (centerM - viewStart) / span;
    const ns = centerM - ratio * newSpan;
    const [cs, ce] = clampWindow(ns, ns + newSpan);
    setViewStart(cs);
    setViewEnd(ce);
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * svgWidth - leftPad;
    const clampedRatio = Math.max(0, Math.min(1, relX / plotWidth));
    const centerM = viewStart + clampedRatio * span;
    zoomBy(e.deltaY > 0 ? 1.25 : 0.8, centerM);
  };

  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    dragRef.current = {
      startX: e.clientX,
      origStart: viewStart,
      origEnd: viewEnd,
      moved: false,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    if (Math.abs(dx) > 4) dragRef.current.moved = true;
    const rect = e.currentTarget.getBoundingClientRect();
    const pxPerMetre = (rect.width * (plotWidth / svgWidth)) / span;
    const dm = -dx / Math.max(0.01, pxPerMetre);
    const [cs, ce] = clampWindow(dragRef.current.origStart + dm, dragRef.current.origEnd + dm);
    setViewStart(cs);
    setViewEnd(ce);
  };

  const handleMouseUp = () => {
    dragRef.current = null;
  };

  // Ruler major & minor ticks
  const majorStep = span <= 3000 ? 500 : span <= 10000 ? 1000 : 2000;
  const minorStep = span <= 3000 ? 100 : span <= 10000 ? 250 : 500;
  const majorTicks: number[] = [];
  for (let m = Math.ceil(viewStart / majorStep) * majorStep; m <= viewEnd; m += majorStep) {
    majorTicks.push(m);
  }
  const minorTicks: number[] = [];
  for (let m = Math.ceil(viewStart / minorStep) * minorStep; m <= viewEnd; m += minorStep) {
    if (m % majorStep !== 0) minorTicks.push(m);
  }

  // Minimap geometry
  const miniLeftPct = ((viewStart - pkgStartM) / pkgSpan) * 100;
  const miniWidthPct = (span / pkgSpan) * 100;

  return (
    <div className="space-y-3" role="region" aria-label="Road Pavement Strip View">
      {/* Controls & Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-ink-muted mr-1">
            {formatRange(viewStart, viewEnd)}
          </span>
          <button
            type="button"
            onClick={() => {
              setViewStart(pkgStartM);
              setViewEnd(pkgEndM);
            }}
            className={`px-2 py-1 rounded-sm border transition-colors ${
              viewStart === pkgStartM && viewEnd === pkgEndM
                ? 'bg-accent-subtle border-accent text-ink-primary font-semibold'
                : 'bg-elevated border-line-strong text-ink-secondary hover:bg-muted'
            }`}
          >
            Full
          </button>
          <button
            type="button"
            onClick={() => {
              setViewStart(8000);
              setViewEnd(14000);
            }}
            className={`px-2 py-1 rounded-sm border font-mono transition-colors ${
              viewStart === 8000 && viewEnd === 14000
                ? 'bg-accent-subtle border-accent text-ink-primary font-semibold'
                : 'bg-elevated border-line-strong text-ink-secondary hover:bg-muted'
            }`}
          >
            8+000–14+000
          </button>
          <button
            type="button"
            onClick={() => {
              setViewStart(9500);
              setViewEnd(12000);
            }}
            className={`px-2 py-1 rounded-sm border font-mono transition-colors ${
              viewStart === 9500 && viewEnd === 12000
                ? 'bg-accent-subtle border-accent text-ink-primary font-semibold'
                : 'bg-elevated border-line-strong text-ink-secondary hover:bg-muted'
            }`}
          >
            9+500–12+000
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => zoomBy(0.65)}
            className="p-1 rounded-sm border border-line-strong bg-elevated hover:bg-muted text-ink-secondary"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => zoomBy(1.5)}
            className="p-1 rounded-sm border border-line-strong bg-elevated hover:bg-muted text-ink-secondary"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-3 text-ink-secondary">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-3 h-3 rounded-[2px] inline-block"
                style={{ backgroundColor: COLORS.APPROVED }}
              />
              Approved
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-3 h-3 rounded-[2px] inline-block pattern-diagonal"
                style={{ backgroundColor: COLORS.UNDER_INSPECTION }}
              />
              Under Inspection
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-3 h-3 rounded-[2px] inline-block"
                style={{ backgroundColor: COLORS.REJECTED }}
              />
              Returned
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-3 h-3 rounded-[2px] inline-block"
                style={{ backgroundColor: COLORS.NOT_STARTED }}
              />
              Not Started
            </span>
          </div>
          {headerActions}
        </div>
      </div>

      {/* Main SVG Strip */}
      <div className="relative overflow-x-auto border border-line-strong rounded-md bg-elevated p-2 select-none">
        <svg
          ref={activeSvgRef}
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full min-w-[740px] cursor-grab active:cursor-grabbing"
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={() => {
            handleMouseUp();
            setHoverInfo(null);
          }}
        >
          <defs>
            <clipPath id="strip-plot-clip">
              <rect
                x={leftPad}
                y={rulerHeight - 2}
                width={plotWidth}
                height={orderedLayers.length * rowHeight + 8}
              />
            </clipPath>
            <pattern
              id="strip-hatch-inspection"
              width="6"
              height="6"
              patternTransform="rotate(45 0 0)"
              patternUnits="userSpaceOnUse"
            >
              <rect width="6" height="6" fill="var(--status-inspection-fill)" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="rgba(0,0,0,0.28)" strokeWidth="2" />
            </pattern>
          </defs>

          {/* Top Chainage Ruler */}
          <line
            x1={leftPad}
            y1={rulerHeight - 6}
            x2={leftPad + plotWidth}
            y2={rulerHeight - 6}
            stroke="var(--border-strong)"
            strokeWidth="1"
          />
          {minorTicks.map((tick) => {
            const x = toX(tick);
            return (
              <line
                key={`min-${tick}`}
                x1={x}
                y1={rulerHeight - 10}
                x2={x}
                y2={rulerHeight - 6}
                stroke="var(--border-strong)"
                strokeWidth="1"
              />
            );
          })}
          {majorTicks.map((tick) => {
            const x = toX(tick);
            return (
              <g key={`maj-${tick}`}>
                <line
                  x1={x}
                  y1={rulerHeight - 14}
                  x2={x}
                  y2={rulerHeight + orderedLayers.length * rowHeight}
                  stroke="var(--border-subtle)"
                  strokeDasharray="2 3"
                />
                <text
                  x={x}
                  y={14}
                  fontSize={10}
                  fontFamily="IBM Plex Mono, monospace"
                  fill="var(--text-secondary)"
                  textAnchor="middle"
                >
                  {formatChainage(tick)}
                </text>
              </g>
            );
          })}

          {/* Layer Rows (BC top -> Embankment bottom) */}
          {orderedLayers.map((layer, idx) => {
            const y = rulerHeight + idx * rowHeight;
            return (
              <g key={layer.layerId}>
                <text
                  x={leftPad - 10}
                  y={y + barHeight / 2 + 4}
                  fontSize={11}
                  fontWeight={600}
                  fontFamily="IBM Plex Sans, sans-serif"
                  fill="var(--text-primary)"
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
                    const fill =
                      seg.status === 'UNDER_INSPECTION'
                        ? 'url(#strip-hatch-inspection)'
                        : COLORS[seg.status];
                    return (
                      <rect
                        key={sIdx}
                        x={x}
                        y={y}
                        width={w}
                        height={barHeight}
                        fill={fill}
                        stroke="var(--bg-elevated)"
                        strokeWidth={0.75}
                        className="cursor-pointer hover:opacity-85"
                        onMouseEnter={(ev) => {
                          const containerRect =
                            ev.currentTarget.ownerSVGElement?.parentElement?.getBoundingClientRect();
                          if (containerRect) {
                            setHoverInfo({
                              x: ev.clientX - containerRect.left,
                              y: ev.clientY - containerRect.top,
                              layerName: layer.layerName,
                              seg,
                            });
                          }
                        }}
                        onMouseLeave={() => setHoverInfo(null)}
                        onClick={() => {
                          if (!dragRef.current?.moved) {
                            onSelectSegment(layer.layerId, layer.layerName, seg);
                          }
                        }}
                      />
                    );
                  })}
                </g>
              </g>
            );
          })}
        </svg>

        {/* Hover Tooltip */}
        {hoverInfo && (
          <div
            style={{
              left: Math.min(hoverInfo.x + 12, 620),
              top: Math.max(8, hoverInfo.y - 54),
            }}
            className="pointer-events-none absolute z-20 rounded-sm border border-line-strong bg-surface px-2.5 py-1.5 text-[11px] shadow-[var(--shadow-overlay)]"
          >
            <div className="font-semibold text-ink-primary">{hoverInfo.layerName}</div>
            <div className="font-mono-num text-ink-secondary">
              {formatRange(hoverInfo.seg.startM, hoverInfo.seg.endM)} (
              {hoverInfo.seg.endM - hoverInfo.seg.startM} m)
            </div>
            <div className="text-ink-muted">{STATUS_LABELS[hoverInfo.seg.status]} · Click for RFIs</div>
          </div>
        )}
      </div>

      {/* Minimap Brush */}
      <div
        className="h-7 rounded-sm border border-line-subtle bg-surface relative overflow-hidden cursor-pointer"
        aria-label="Chainage minimap"
        onMouseDown={(e) => {
          minimapDragRef.current = {
            startX: e.clientX,
            origStart: viewStart,
            origEnd: viewEnd,
          };
          const rect = e.currentTarget.getBoundingClientRect();
          const clickRatio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          const center = pkgStartM + clickRatio * pkgSpan;
          const [cs, ce] = clampWindow(center - span / 2, center + span / 2);
          setViewStart(cs);
          setViewEnd(ce);
        }}
        onMouseMove={(e) => {
          if (!minimapDragRef.current || e.buttons !== 1) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          const center = pkgStartM + ratio * pkgSpan;
          const [cs, ce] = clampWindow(center - span / 2, center + span / 2);
          setViewStart(cs);
          setViewEnd(ce);
        }}
        onMouseUp={() => {
          minimapDragRef.current = null;
        }}
      >
        {/* Miniature layer bars */}
        <div className="absolute inset-0 flex flex-col justify-center gap-[1px] px-0.5 opacity-60">
          {orderedLayers.map((l) => (
            <div key={l.layerId} className="h-[2px] w-full relative">
              {l.segments
                .filter((s) => s.status !== 'NOT_STARTED')
                .map((s, i) => (
                  <div
                    key={i}
                    style={{
                      left: `${((s.startM - pkgStartM) / pkgSpan) * 100}%`,
                      width: `${((s.endM - s.startM) / pkgSpan) * 100}%`,
                      backgroundColor: COLORS[s.status],
                    }}
                    className="absolute top-0 bottom-0"
                  />
                ))}
            </div>
          ))}
        </div>
        {/* Viewport Window */}
        <div
          style={{ left: `${miniLeftPct}%`, width: `${miniWidthPct}%` }}
          className="absolute top-0 bottom-0 border-2 border-accent bg-accent/15 pointer-events-none"
        />
      </div>
    </div>
  );
}
