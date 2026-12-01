import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { StatusBadge } from '../components/StatusBadge';
import { StripLayer, StripSegment, StripView } from '../components/StripView';
import { apiFetch } from '../lib/api';
import { formatIST, formatRange, formatRfiNo } from '../lib/chainage';
import { PackageItem, RfiItem } from './RfiListPage';

interface LayerProgress {
  layerId: number;
  layerName: string;
  seq: number;
  kmDoneFormatted: string;
  totalKm: number;
  percent: number;
}

interface PlanVsActualLayer {
  layerId: number;
  layerName: string;
  plannedTodayKm: number;
  actualTodayKm: number;
  daysBehind: number;
  series: { date: string; plannedCumulativeKm: number; actualCumulativeKm: number | null }[];
}

export function DashboardPage() {
  const [selectedPkgId, setSelectedPkgId] = useState<number | null>(null);
  const [selectedChartLayerId, setSelectedChartLayerId] = useState<number | null>(null);
  const [clickedStretch, setClickedStretch] = useState<{
    layerId: number;
    layerName: string;
    seg: StripSegment;
  } | null>(null);

  const packagesQuery = useQuery({
    queryKey: ['packages'],
    queryFn: () => apiFetch<{ packages: PackageItem[] }>('/packages'),
  });

  useEffect(() => {
    if (packagesQuery.data?.packages.length && selectedPkgId === null) {
      setSelectedPkgId(packagesQuery.data.packages[0].id);
    }
  }, [packagesQuery.data, selectedPkgId]);

  const progressQuery = useQuery({
    queryKey: ['progress', selectedPkgId],
    queryFn: () =>
      apiFetch<{ package: PackageItem; progress: LayerProgress[] }>(
        `/packages/${selectedPkgId}/progress`,
      ),
    enabled: selectedPkgId !== null,
  });

  const stripQuery = useQuery({
    queryKey: ['strip', selectedPkgId],
    queryFn: () =>
      apiFetch<{ package: PackageItem; strip: StripLayer[] }>(
        `/packages/${selectedPkgId}/strip`,
      ),
    enabled: selectedPkgId !== null,
  });

  const pvaQuery = useQuery({
    queryKey: ['plan-vs-actual', selectedPkgId],
    queryFn: () =>
      apiFetch<{ layers: PlanVsActualLayer[] }>(
        `/packages/${selectedPkgId}/plan-vs-actual`,
      ),
    enabled: selectedPkgId !== null,
  });

  const stuckQuery = useQuery({
    queryKey: ['stuck', selectedPkgId],
    queryFn: () =>
      apiFetch<{
        layerStuck: {
          layerName: string;
          nextLayerName: string;
          startM: number;
          endM: number;
          approvedAt: string;
          daysWaiting: number;
        }[];
        inspectionOverdue: {
          id: number;
          rfiNo: string;
          layerName: string;
          startM: number;
          endM: number;
          status: string;
          engineerName: string;
          hoursWaiting: number;
        }[];
      }>(`/packages/${selectedPkgId}/stuck`),
    enabled: selectedPkgId !== null,
  });

  const segmentRfisQuery = useQuery({
    queryKey: [
      'segment-rfis',
      selectedPkgId,
      clickedStretch?.layerId,
      clickedStretch?.seg.startM,
      clickedStretch?.seg.endM,
    ],
    queryFn: () =>
      apiFetch<{ rfis: RfiItem[] }>(
        `/packages/${selectedPkgId}/rfis?layer=${clickedStretch!.layerId}&from=${clickedStretch!.seg.startM}&to=${clickedStretch!.seg.endM}`,
      ),
    enabled: Boolean(selectedPkgId && clickedStretch),
  });

  useEffect(() => {
    if (pvaQuery.data?.layers.length && selectedChartLayerId === null) {
      setSelectedChartLayerId(pvaQuery.data.layers[0].layerId);
    }
  }, [pvaQuery.data, selectedChartLayerId]);

  const activeChartLayer =
    pvaQuery.data?.layers.find((l) => l.layerId === selectedChartLayerId) ??
    pvaQuery.data?.layers[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Progress Dashboard</h1>
          <p className="text-sm text-slate-500">
            Approved RFIs are the sole source of progress. Click any strip segment to inspect RFIs.
          </p>
        </div>
        <select
          value={selectedPkgId ?? ''}
          onChange={(e) => {
            setSelectedPkgId(Number(e.target.value));
            setClickedStretch(null);
          }}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white font-medium"
        >
          {packagesQuery.data?.packages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} — {p.name}
            </option>
          ))}
        </select>
      </div>

      {/* KM Done Cards */}
      {progressQuery.data && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {progressQuery.data.progress.map((lp) => (
            <div key={lp.layerId} className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-semibold text-slate-500 uppercase">{lp.layerName}</div>
              <div className="text-2xl font-bold text-slate-900 mt-1">
                {lp.kmDoneFormatted} <span className="text-xs font-normal text-slate-500">km</span>
              </div>
              <div className="mt-2 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full"
                  style={{ width: `${Math.min(100, lp.percent)}%` }}
                />
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {lp.percent}% of {lp.totalKm} km
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Strip View + Side Panel */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">Layer-wise Chainage Strip View</h2>
        {stripQuery.isLoading ? (
          <div className="p-6 text-center text-sm text-slate-500">Loading strip view...</div>
        ) : stripQuery.data ? (
          <StripView
            pkgStartM={stripQuery.data.package.start_m}
            pkgEndM={stripQuery.data.package.end_m}
            layers={stripQuery.data.strip}
            onSelectSegment={(layerId, layerName, seg) =>
              setClickedStretch({ layerId, layerName, seg })
            }
          />
        ) : null}

        {clickedStretch && (
          <div className="mt-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <div className="text-sm font-semibold text-slate-900">
                RFIs for {clickedStretch.layerName} (
                {formatRange(clickedStretch.seg.startM, clickedStretch.seg.endM)})
              </div>
              <button
                type="button"
                onClick={() => setClickedStretch(null)}
                className="text-xs text-slate-500 hover:text-slate-800"
              >
                Close
              </button>
            </div>
            {segmentRfisQuery.isLoading ? (
              <div className="text-xs text-slate-500">Loading RFIs...</div>
            ) : segmentRfisQuery.data?.rfis.length === 0 ? (
              <div className="text-xs text-slate-500">No RFIs recorded on this stretch yet.</div>
            ) : (
              <div className="space-y-2">
                {segmentRfisQuery.data?.rfis.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 bg-white p-2.5 rounded-lg border border-slate-200 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <Link
                        to={`/rfis/${r.id}`}
                        className="font-semibold text-slate-900 hover:underline"
                      >
                        {formatRfiNo(r.rfi_no, r.revision)}
                      </Link>
                      <span className="font-mono text-slate-600">
                        {formatRange(r.start_m, r.end_m)}
                      </span>
                    </div>
                    <StatusBadge status={r.status} />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Planned vs Actual Chart */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Planned vs Actual Progress</h2>
            <p className="text-xs text-slate-500">Cumulative km over time</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {pvaQuery.data?.layers.map((l) => (
              <button
                key={l.layerId}
                type="button"
                onClick={() => setSelectedChartLayerId(l.layerId)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                  activeChartLayer?.layerId === l.layerId
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {l.layerName}
              </button>
            ))}
          </div>
        </div>

        {activeChartLayer && (
          <>
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <div>
                Planned Today: <strong>{activeChartLayer.plannedTodayKm.toFixed(3)} km</strong>
              </div>
              <div>
                Actual Today: <strong>{activeChartLayer.actualTodayKm.toFixed(3)} km</strong>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                  activeChartLayer.daysBehind > 0
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {activeChartLayer.daysBehind > 0
                  ? `${activeChartLayer.daysBehind} days behind`
                  : 'On schedule (0 days behind)'}
              </span>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={activeChartLayer.series}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} unit=" km" />
                  <Tooltip />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="plannedCumulativeKm"
                    name="Planned (km)"
                    stroke="#64748b"
                    strokeDasharray="5 5"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="actualCumulativeKm"
                    name="Actual (km)"
                    stroke="#10b981"
                    strokeWidth={2.5}
                    connectNulls={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </div>

      {/* Stuck Stretches & Overdue Inspections */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-3">
            Stuck Stretches (&gt;30 days without next layer)
          </h2>
          {stuckQuery.data?.layerStuck.length === 0 ? (
            <div className="text-sm text-slate-500">No stuck stretches.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="px-3 py-2">Layer</th>
                    <th className="px-3 py-2">Range</th>
                    <th className="px-3 py-2">Approved</th>
                    <th className="px-3 py-2">Waiting</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {stuckQuery.data?.layerStuck.map((s, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-2 font-medium">
                        {s.layerName} → {s.nextLayerName}
                      </td>
                      <td className="px-3 py-2 font-mono">{formatRange(s.startM, s.endM)}</td>
                      <td className="px-3 py-2 text-slate-500">{formatIST(s.approvedAt)}</td>
                      <td className="px-3 py-2 font-semibold text-rose-700">{s.daysWaiting}d</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-3">
            Overdue Inspections (&gt;48 hours)
          </h2>
          {stuckQuery.data?.inspectionOverdue.length === 0 ? (
            <div className="text-sm text-slate-500">No overdue inspections.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="px-3 py-2">RFI</th>
                    <th className="px-3 py-2">Layer</th>
                    <th className="px-3 py-2">Engineer</th>
                    <th className="px-3 py-2">Waiting</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {stuckQuery.data?.inspectionOverdue.map((o) => (
                    <tr key={o.id}>
                      <td className="px-3 py-2 font-semibold">
                        <Link to={`/rfis/${o.id}`} className="hover:underline">
                          {o.rfiNo}
                        </Link>
                      </td>
                      <td className="px-3 py-2">{o.layerName}</td>
                      <td className="px-3 py-2">{o.engineerName}</td>
                      <td className="px-3 py-2 font-semibold text-amber-700">{o.hoursWaiting}h</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
