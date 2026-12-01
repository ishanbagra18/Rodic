import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Clock, Download, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { StatusBadge } from '../components/StatusBadge';
import { StripLayer, StripSegment, StripView } from '../components/StripView';
import { apiFetch, getToken } from '../lib/api';
import { useAppState } from '../lib/appState';
import { formatIST, formatRange, formatRfiNo } from '../lib/chainage';
import { exportStripAsPng } from '../lib/exportPng';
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
  const { selectedPackageId, selectedPackage, setSelectedPackageId, packages } = useAppState();
  const [asOnDate, setAsOnDate] = useState<string>('');
  const [clickedStretch, setClickedStretch] = useState<{
    layerId: number;
    layerName: string;
    seg: StripSegment;
  } | null>(null);
  const stripSvgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (packages.length && selectedPackageId === null) {
      setSelectedPackageId(packages[0].id);
    }
  }, [packages, selectedPackageId, setSelectedPackageId]);

  const pkgId = selectedPackageId;

  const progressQuery = useQuery({
    queryKey: ['progress', pkgId, asOnDate],
    queryFn: () =>
      apiFetch<{ package: PackageItem; progress: LayerProgress[] }>(
        `/packages/${pkgId}/progress${asOnDate ? `?asOn=${asOnDate}` : ''}`,
      ),
    enabled: pkgId !== null,
  });

  const stripQuery = useQuery({
    queryKey: ['strip', pkgId, asOnDate],
    queryFn: () =>
      apiFetch<{ package: PackageItem; strip: StripLayer[] }>(
        `/packages/${pkgId}/strip${asOnDate ? `?asOn=${asOnDate}` : ''}`,
      ),
    enabled: pkgId !== null,
  });

  const pvaQuery = useQuery({
    queryKey: ['plan-vs-actual', pkgId, asOnDate],
    queryFn: () =>
      apiFetch<{ layers: PlanVsActualLayer[] }>(
        `/packages/${pkgId}/plan-vs-actual${asOnDate ? `?asOn=${asOnDate}` : ''}`,
      ),
    enabled: pkgId !== null,
  });

  const stuckQuery = useQuery({
    queryKey: ['stuck', pkgId],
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
      }>(`/packages/${pkgId}/stuck`),
    enabled: pkgId !== null,
  });

  const segmentRfisQuery = useQuery({
    queryKey: [
      'segment-rfis',
      pkgId,
      clickedStretch?.layerId,
      clickedStretch?.seg.startM,
      clickedStretch?.seg.endM,
    ],
    queryFn: () =>
      apiFetch<{ rfis: RfiItem[] }>(
        `/packages/${pkgId}/rfis?layer=${clickedStretch!.layerId}&from=${clickedStretch!.seg.startM}&to=${clickedStretch!.seg.endM}`,
      ),
    enabled: Boolean(pkgId && clickedStretch),
  });

  const pkgInfo = progressQuery.data?.package ?? selectedPackage;
  const pvaMap = new Map((pvaQuery.data?.layers ?? []).map((l) => [l.layerId, l]));

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-surface border border-line-subtle rounded-md px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[12px] font-semibold px-1.5 py-0.5 rounded-sm bg-accent-subtle text-accent-fg border border-accent">
              {pkgInfo?.code ?? 'PKG'}
            </span>
            <h1 className="text-[18px] font-semibold text-ink-primary">
              {pkgInfo?.name ?? 'Corridor Progress'}
            </h1>
          </div>
          <p className="text-[12px] text-ink-secondary mt-0.5">
            {selectedPackage?.contractor_company_name
              ? `Contractor: ${selectedPackage.contractor_company_name} · `
              : ''}
            Bounds:{' '}
            <span className="font-mono">
              {pkgInfo ? formatRange(pkgInfo.start_m, pkgInfo.end_m) : '0+000 – 20+000'}
            </span>
            {' · '}Source of truth: <code className="font-mono">approved_stretches</code>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-[12px]">
            <label htmlFor="as-on-date" className="text-ink-secondary font-medium">
              As on:
            </label>
            <input
              id="as-on-date"
              type="date"
              value={asOnDate}
              onChange={(e) => setAsOnDate(e.target.value)}
              className="rounded-sm border border-line-strong bg-elevated px-2.5 py-1 text-[12px] font-mono text-ink-primary"
            />
            {asOnDate && (
              <button
                type="button"
                onClick={() => setAsOnDate('')}
                className="text-[11px] text-ink-muted hover:text-ink-primary underline"
              >
                Today
              </button>
            )}
          </div>
          {pkgId !== null && (
            <button
              type="button"
              onClick={async () => {
                const base = import.meta.env.VITE_API_URL || 'http://localhost:4000/api/v1';
                const qs = asOnDate ? `?weekEnding=${asOnDate}` : '';
                const res = await fetch(`${base}/packages/${pkgId}/reports/weekly${qs}`, {
                  headers: { Authorization: `Bearer ${getToken() ?? ''}` },
                });
                if (!res.ok) return;
                const blob = await res.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${pkgInfo?.code ?? 'PKG'}-weekly-${asOnDate || 'report'}.pdf`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-accent hover:bg-accent-hover text-accent-text text-[12px] font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Weekly Report</span>
            </button>
          )}
        </div>
      </div>

      {/* Layer Summary Table */}
      <section className="bg-surface border border-line-subtle rounded-md overflow-hidden">
        <div className="px-4 py-2.5 bg-elevated border-b border-line-subtle flex items-center justify-between">
          <h2 className="text-[13px] font-semibold uppercase tracking-wider text-ink-secondary">
            Layer-wise Progress Summary
          </h2>
          <span className="text-[11px] font-mono text-ink-muted">
            {asOnDate ? `SNAPSHOT: ${asOnDate}` : 'LIVE'}
          </span>
        </div>
        {progressQuery.isLoading ? (
          <div className="p-4 space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-8 bg-muted rounded-sm animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="cr-table">
              <thead>
                <tr>
                  <th>Layer</th>
                  <th className="!text-right">km Done</th>
                  <th className="!text-right">Target km</th>
                  <th className="w-[220px]">Completion</th>
                  <th className="!text-right">Planned to Date</th>
                  <th className="!text-right">Schedule Variance</th>
                </tr>
              </thead>
              <tbody>
                {(progressQuery.data?.progress ?? []).map((layer) => {
                  const pva = pvaMap.get(layer.layerId);
                  const daysBehind = pva?.daysBehind ?? 0;
                  return (
                    <tr key={layer.layerId}>
                      <td className="font-semibold text-ink-primary">
                        <span className="font-mono text-[11px] text-ink-muted mr-2">
                          0{layer.seq}
                        </span>
                        {layer.layerName}
                      </td>
                      <td className="text-right font-mono-num font-semibold text-ink-primary">
                        {layer.kmDoneFormatted} km
                      </td>
                      <td className="text-right font-mono-num text-ink-muted">
                        {layer.totalKm.toFixed(3)} km
                      </td>
                      <td>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 rounded-[2px] bg-muted overflow-hidden">
                            <div
                              style={{
                                width: `${Math.min(100, layer.percent)}%`,
                                backgroundColor: 'var(--status-approved-fill)',
                              }}
                              className="h-full"
                            />
                          </div>
                          <span className="font-mono-num text-[11px] text-ink-secondary w-11 text-right">
                            {layer.percent.toFixed(1)}%
                          </span>
                        </div>
                      </td>
                      <td className="text-right font-mono-num text-ink-secondary">
                        {pva ? `${pva.plannedTodayKm.toFixed(3)} km` : '—'}
                      </td>
                      <td className="text-right">
                        {daysBehind > 0 ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-sm bg-[var(--status-rejected-bg)] text-[var(--status-rejected-fg)] border border-[var(--status-rejected-border)] font-mono-num text-[11px] font-semibold">
                            {daysBehind} d behind
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-sm bg-[var(--status-approved-bg)] text-[var(--status-approved-fg)] border border-[var(--status-approved-border)] font-mono-num text-[11px] font-semibold">
                            On track
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Hero Strip View */}
      <section className="bg-surface border border-line-subtle rounded-md p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-semibold text-ink-primary">
              Pavement Layer Strip View
            </h2>
            <p className="text-[12px] text-ink-muted">
              Scroll wheel to zoom, drag to pan, or click any segment to inspect underlying RFIs.
            </p>
          </div>
        </div>
        {stripQuery.isLoading ? (
          <div className="h-56 rounded-md bg-muted animate-pulse" />
        ) : stripQuery.data ? (
          <StripView
            svgRef={stripSvgRef}
            pkgStartM={stripQuery.data.package.start_m}
            pkgEndM={stripQuery.data.package.end_m}
            layers={stripQuery.data.strip}
            onSelectSegment={(layerId, layerName, seg) =>
              setClickedStretch({ layerId, layerName, seg })
            }
            headerActions={
              <button
                type="button"
                onClick={() => {
                  if (stripSvgRef.current && pkgInfo) {
                    void exportStripAsPng(stripSvgRef.current, {
                      packageCode: pkgInfo.code,
                      packageName: pkgInfo.name,
                      asOnDate: asOnDate || undefined,
                    });
                  }
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-line-strong bg-elevated hover:bg-muted text-[12px] font-medium text-ink-primary"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export PNG</span>
              </button>
            }
          />
        ) : null}
      </section>

      {/* Segment RFIs Right-Side Drawer */}
      <Dialog.Root
        open={Boolean(clickedStretch)}
        onOpenChange={(open) => !open && setClickedStretch(null)}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/35 transition-opacity duration-150" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed top-0 right-0 bottom-0 z-50 w-[92vw] max-w-[420px] bg-elevated border-l border-line-strong shadow-[var(--shadow-overlay)] flex flex-col"
          >
            <div className="px-4 py-3 border-b border-line-subtle flex items-center justify-between">
              <div>
                <Dialog.Title className="text-[15px] font-semibold text-ink-primary">
                  {clickedStretch?.layerName} · Segment RFIs
                </Dialog.Title>
                <div className="text-[12px] font-mono text-ink-muted">
                  {clickedStretch
                    ? formatRange(clickedStretch.seg.startM, clickedStretch.seg.endM)
                    : ''}{' '}
                  ({clickedStretch?.seg.status.replace(/_/g, ' ')})
                </div>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close drawer"
                  className="p-1.5 rounded-sm text-ink-muted hover:text-ink-primary hover:bg-muted"
                >
                  <X className="w-4 h-4" />
                </button>
              </Dialog.Close>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {segmentRfisQuery.isLoading ? (
                <div className="space-y-2">
                  <div className="h-16 bg-muted rounded-sm animate-pulse" />
                  <div className="h-16 bg-muted rounded-sm animate-pulse" />
                </div>
              ) : (segmentRfisQuery.data?.rfis ?? []).length === 0 ? (
                <div className="text-[13px] text-ink-muted py-6 text-center">
                  No RFIs recorded for this stretch.
                </div>
              ) : (
                segmentRfisQuery.data?.rfis.map((r) => (
                  <Link
                    key={r.id}
                    to={`/rfis/${r.id}`}
                    className="block p-3 rounded-sm border border-line-subtle bg-surface hover:border-accent transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-num font-semibold text-[13px] text-ink-primary">
                        {formatRfiNo(r.rfi_no, r.revision)}
                      </span>
                      <StatusBadge status={r.status} />
                    </div>
                    <div className="text-[12px] font-mono text-ink-secondary mt-1">
                      {formatRange(r.start_m, r.end_m)} ({r.end_m - r.start_m} m)
                    </div>
                    <div className="text-[11px] text-ink-muted mt-1">
                      {r.engineer_name ? `Eng: ${r.engineer_name}` : 'Unassigned'} ·{' '}
                      {formatIST(r.submitted_at)}
                    </div>
                  </Link>
                ))
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Planned vs Actual Small-Multiples Grid */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-ink-primary">
            Planned vs Actual Cumulative Progress (Small Multiples)
          </h2>
          <div className="flex items-center gap-4 text-[12px] text-ink-secondary">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 border-t-2 border-dashed border-ink-muted inline-block" />
              Planned
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 border-t-2 border-accent inline-block" />
              Actual
            </span>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {(pvaQuery.data?.layers ?? []).map((layer) => (
            <div
              key={layer.layerId}
              className="bg-surface border border-line-subtle rounded-md p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-ink-primary">{layer.layerName}</span>
                <span className="font-mono-num text-[11px] text-ink-secondary">
                  {layer.actualTodayKm.toFixed(3)} / {layer.plannedTodayKm.toFixed(3)} km
                  {layer.daysBehind > 0 && (
                    <span className="ml-1.5 text-[var(--status-rejected-fg)] font-semibold">
                      (-{layer.daysBehind}d)
                    </span>
                  )}
                </span>
              </div>
              <div className="h-[150px]" aria-label={`${layer.layerName} planned vs actual chart`}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={layer.series} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                    <CartesianGrid stroke="var(--border-subtle)" strokeDasharray="2 2" />
                    <XAxis dataKey="date" tick={{ fontSize: 10, fill: 'var(--text-muted)' }} />
                    <YAxis
                      domain={[0, pkgInfo ? pkgInfo.end_m / 1000 : 20]}
                      tick={{ fontSize: 10, fill: 'var(--text-muted)' }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-strong)',
                        fontSize: '11px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="plannedCumulativeKm"
                      fill="var(--status-rejected-bg)"
                      fillOpacity={layer.daysBehind > 0 ? 0.35 : 0}
                      stroke="none"
                    />
                    <Line
                      type="monotone"
                      dataKey="plannedCumulativeKm"
                      name="Planned (km)"
                      stroke="var(--text-muted)"
                      strokeWidth={1.5}
                      strokeDasharray="4 4"
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="actualCumulativeKm"
                      name="Actual (km)"
                      stroke="var(--accent)"
                      strokeWidth={2}
                      dot={{ r: 2 }}
                      connectNulls={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Attention Panel: Stuck Stretches & Overdue Inspections */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-surface border border-line-subtle rounded-md overflow-hidden">
          <div className="px-4 py-2.5 bg-elevated border-b border-line-subtle flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-accent-fg" />
            <h2 className="text-[13px] font-semibold text-ink-primary">
              Stuck Stretches (&gt; 30 days without next layer)
            </h2>
          </div>
          {(stuckQuery.data?.layerStuck ?? []).length === 0 ? (
            <div className="p-4 text-[13px] text-ink-muted">No stuck stretches detected.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="cr-table">
                <thead>
                  <tr>
                    <th>Layer → Next</th>
                    <th>Chainage</th>
                    <th className="!text-right">Waiting</th>
                  </tr>
                </thead>
                <tbody>
                  {stuckQuery.data?.layerStuck.map((s, idx) => (
                    <tr key={idx}>
                      <td className="font-medium">
                        {s.layerName} → {s.nextLayerName}
                      </td>
                      <td className="font-mono-num text-[12px] text-ink-secondary">
                        {formatRange(s.startM, s.endM)}
                      </td>
                      <td className="text-right font-mono-num font-semibold text-[var(--status-rejected-fg)]">
                        {s.daysWaiting} d
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-surface border border-line-subtle rounded-md overflow-hidden">
          <div className="px-4 py-2.5 bg-elevated border-b border-line-subtle flex items-center gap-2">
            <Clock className="w-4 h-4 text-[var(--status-rejected-fg)]" />
            <h2 className="text-[13px] font-semibold text-ink-primary">
              Inspections Overdue (&gt; 48 h)
            </h2>
          </div>
          {(stuckQuery.data?.inspectionOverdue ?? []).length === 0 ? (
            <div className="p-4 text-[13px] text-ink-muted">No overdue inspections.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="cr-table">
                <thead>
                  <tr>
                    <th>RFI No</th>
                    <th>Layer</th>
                    <th>Chainage</th>
                    <th className="!text-right">Waiting</th>
                  </tr>
                </thead>
                <tbody>
                  {stuckQuery.data?.inspectionOverdue.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <Link
                          to={`/rfis/${o.id}`}
                          className="font-mono-num font-semibold text-ink-primary hover:text-accent-fg hover:underline"
                        >
                          {o.rfiNo}
                        </Link>
                      </td>
                      <td>{o.layerName}</td>
                      <td className="font-mono-num text-[12px] text-ink-secondary">
                        {formatRange(o.startM, o.endM)}
                      </td>
                      <td className="text-right font-mono-num font-semibold text-[var(--status-rejected-fg)]">
                        {o.hoursWaiting} h
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
