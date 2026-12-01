import { formatChainage } from '../lib/chainage';

interface Interval {
  startM: number;
  endM: number;
}

export function MiniStrip({
  startM,
  endM,
  missing,
  requiredLayerName,
}: {
  startM: number;
  endM: number;
  missing: Interval[];
  requiredLayerName?: string;
}) {
  const total = endM - startM;
  if (total <= 0) return null;

  const width = 600;
  const toX = (m: number) => ((m - startM) / total) * width;

  return (
    <div className="mt-3 p-3 bg-white rounded-lg border border-rose-200">
      <div className="text-xs font-medium text-slate-700 mb-2">
        Requested Stretch ({formatChainage(startM)} – {formatChainage(endM)})
        {requiredLayerName ? ` vs ${requiredLayerName} Approval` : ''}
      </div>
      <svg viewBox={`0 0 ${width} 44`} className="w-full h-11">
        {/* Base: approved (green) */}
        <rect x={0} y={4} width={width} height={22} rx={3} fill="#10b981" />
        {/* Missing: red */}
        {missing.map((m, i) => {
          const x = Math.max(0, toX(m.startM));
          const w = Math.max(2, toX(m.endM) - x);
          return (
            <rect key={i} x={x} y={4} width={w} height={22} fill="#ef4444" />
          );
        })}
        <text x={0} y={40} fontSize={10} fill="#475569">
          {formatChainage(startM)}
        </text>
        <text x={width} y={40} fontSize={10} fill="#475569" textAnchor="end">
          {formatChainage(endM)}
        </text>
      </svg>
      <div className="flex items-center gap-4 text-xs text-slate-600 mt-1">
        <span className="inline-flex items-center gap-1">
          <span className="w-3 h-3 rounded-sm bg-emerald-500 inline-block" /> Lower layer approved
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-3 h-3 rounded-sm bg-rose-500 inline-block" /> Missing / Not eligible
        </span>
      </div>
    </div>
  );
}
