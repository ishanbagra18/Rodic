import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { MiniStrip } from '../components/MiniStrip';
import { ApiError, apiFetch } from '../lib/api';
import { useAppState } from '../lib/appState';
import { formatChainage, formatRange, parseChainage } from '../lib/chainage';
import { LayerItem, PackageItem } from './RfiListPage';

interface LayerErrorDetails {
  missing?: { startM: number; endM: number }[];
  requiredLayer?: { name: string };
}

interface StripLayerResp {
  layerId: number;
  layerName: string;
  seq: number;
  segments: { startM: number; endM: number; status: string }[];
}

interface Interval {
  startM: number;
  endM: number;
}

function subtractIntervals(target: Interval, covered: Interval[]): Interval[] {
  const sorted = [...covered]
    .filter((c) => c.endM > target.startM && c.startM < target.endM)
    .sort((a, b) => a.startM - b.startM);
  const missing: Interval[] = [];
  let cursor = target.startM;
  for (const seg of sorted) {
    if (seg.startM > cursor) {
      missing.push({ startM: cursor, endM: Math.min(seg.startM, target.endM) });
    }
    cursor = Math.max(cursor, seg.endM);
    if (cursor >= target.endM) break;
  }
  if (cursor < target.endM) {
    missing.push({ startM: cursor, endM: target.endM });
  }
  return missing;
}

/** Formats raw digits or partial km+m input toward __+___ without fighting backspace. */
function maskChainageInput(raw: string): string {
  const cleaned = raw.replace(/[^\d+]/g, '');
  if (cleaned.includes('+')) {
    const [kmPart, mPart = ''] = cleaned.split('+');
    return `${kmPart.slice(0, 3)}+${mPart.slice(0, 3)}`;
  }
  if (cleaned.length > 3) {
    return `${cleaned.slice(0, cleaned.length - 3)}+${cleaned.slice(-3)}`;
  }
  return cleaned;
}

export function NewRfiPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { selectedPackageId, pushToast } = useAppState();

  const packagesQuery = useQuery({
    queryKey: ['packages'],
    queryFn: () => apiFetch<{ packages: PackageItem[] }>('/packages'),
  });
  const layersQuery = useQuery({
    queryKey: ['layers'],
    queryFn: () => apiFetch<{ layers: LayerItem[] }>('/layers'),
  });

  const [packageId, setPackageId] = useState<number | ''>('');
  const [layerId, setLayerId] = useState<number | ''>('');
  const [fromStr, setFromStr] = useState('10+000');
  const [toStr, setToStr] = useState('10+500');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<LayerErrorDetails | null>(null);

  useEffect(() => {
    if (packagesQuery.data?.packages.length && packageId === '') {
      setPackageId(selectedPackageId ?? packagesQuery.data.packages[0].id);
    }
  }, [packagesQuery.data, packageId, selectedPackageId]);

  useEffect(() => {
    if (layersQuery.data?.layers.length && layerId === '') {
      setLayerId(layersQuery.data.layers[0].id);
    }
  }, [layersQuery.data, layerId]);

  const stripQuery = useQuery({
    queryKey: ['strip', packageId],
    queryFn: () =>
      apiFetch<{ strip: StripLayerResp[] }>(`/packages/${packageId}/strip`),
    enabled: Boolean(packageId),
  });

  const curingQuery = useQuery({
    queryKey: ['curing-times'],
    queryFn: () =>
      apiFetch<{ curingTimes: { layerId: number; layerName: string; hours: number }[] }>(
        '/layers/curing-times',
      ),
  });

  const activePkg = packagesQuery.data?.packages.find((p) => p.id === Number(packageId)) ?? null;
  const sortedLayers = useMemo(
    () => [...(layersQuery.data?.layers ?? [])].sort((a, b) => a.seq - b.seq),
    [layersQuery.data],
  );
  const activeLayerIdx = sortedLayers.findIndex((l) => l.id === Number(layerId));
  const activeLayer = activeLayerIdx >= 0 ? sortedLayers[activeLayerIdx] : null;
  const lowerLayer = activeLayerIdx > 0 ? sortedLayers[activeLayerIdx - 1] : null;

  const parsedRange = useMemo<{ startM: number; endM: number; error?: string }>(() => {
    try {
      const startM = parseChainage(fromStr);
      const endM = parseChainage(toStr);
      if (startM >= endM) {
        return { startM, endM, error: 'Start chainage must be less than end chainage.' };
      }
      if (activePkg && (startM < activePkg.start_m || endM > activePkg.end_m)) {
        return {
          startM,
          endM,
          error: `Range must be within ${activePkg.code} bounds (${formatRange(activePkg.start_m, activePkg.end_m)}).`,
        };
      }
      return { startM, endM };
    } catch (e) {
      return { startM: 0, endM: 0, error: (e as Error).message };
    }
  }, [fromStr, toStr, activePkg]);

  // Live layer-check preview against the lower layer's approved stretches
  const livePreview = useMemo(() => {
    if (parsedRange.error || !lowerLayer || !stripQuery.data?.strip) {
      return null;
    }
    const lowerStrip = stripQuery.data.strip.find((l) => l.layerId === lowerLayer.id);
    if (!lowerStrip) return null;
    const approved = lowerStrip.segments
      .filter((s) => s.status === 'APPROVED')
      .map((s) => ({ startM: s.startM, endM: s.endM }));
    const missing = subtractIntervals(
      { startM: parsedRange.startM, endM: parsedRange.endM },
      approved,
    );
    return { missing, lowerLayerName: lowerLayer.name };
  }, [parsedRange, lowerLayer, stripQuery.data]);

  const lowerCuringHours = useMemo(() => {
    if (!lowerLayer || !curingQuery.data?.curingTimes) return 0;
    return curingQuery.data.curingTimes.find((c) => c.layerId === lowerLayer.id)?.hours ?? 0;
  }, [lowerLayer, curingQuery.data]);

  const handleSave = async (andSubmit: boolean) => {
    setErrorMsg(null);
    setErrorDetails(null);

    if (parsedRange.error) {
      setErrorMsg(parsedRange.error);
      return;
    }
    if (!packageId || !layerId) {
      setErrorMsg('Please select a package and layer.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await apiFetch<{ rfi: { id: number; version: number } }>('/rfis', {
        method: 'POST',
        body: JSON.stringify({
          packageId: Number(packageId),
          layerId: Number(layerId),
          startM: parsedRange.startM,
          endM: parsedRange.endM,
          description,
        }),
      });

      if (andSubmit) {
        try {
          await apiFetch(`/rfis/${created.rfi.id}/submit`, {
            method: 'POST',
            body: JSON.stringify({ version: created.rfi.version }),
          });
          pushToast('success', 'RFI created and submitted for inspection');
        } catch (submitErr) {
          await queryClient.invalidateQueries({ queryKey: ['rfis'] });
          if (submitErr instanceof ApiError) {
            setErrorMsg(submitErr.message);
            setErrorDetails((submitErr.details as LayerErrorDetails) ?? null);
            return;
          }
          throw submitErr;
        }
      } else {
        pushToast('success', 'RFI saved as Draft');
      }

      await queryClient.invalidateQueries({ queryKey: ['rfis'] });
      navigate(`/rfis/${created.rfi.id}`);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to create RFI');
    } finally {
      setSubmitting(false);
    }
  };

  const onSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    void handleSave(true);
  };

  const lengthM = !parsedRange.error ? parsedRange.endM - parsedRange.startM : 0;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[20px] font-semibold text-ink-primary">Raise RFI</h1>
        <p className="text-[13px] text-ink-secondary">
          Enter chainage in <code className="font-mono">km+mmm</code> format (e.g.{' '}
          <code className="font-mono">10+000</code> to <code className="font-mono">10+500</code>).
          Lower-layer approval is checked live before submission.
        </p>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="p-4 rounded-md bg-[var(--status-rejected-bg)] border border-[var(--status-rejected-border)] text-[var(--status-rejected-fg)]"
        >
          <div className="font-semibold text-[13px]">{errorMsg}</div>
          {errorDetails?.missing && errorDetails.missing.length > 0 && (
            <>
              <ul className="mt-2 list-disc list-inside text-[12px] font-mono space-y-0.5">
                {errorDetails.missing.map((m, i) => (
                  <li key={i}>
                    {formatChainage(m.startM)} to {formatChainage(m.endM)}
                  </li>
                ))}
              </ul>
              {!parsedRange.error && (
                <MiniStrip
                  startM={parsedRange.startM}
                  endM={parsedRange.endM}
                  missing={errorDetails.missing}
                  requiredLayerName={errorDetails.requiredLayer?.name}
                />
              )}
            </>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4 items-start">
        <form
          onSubmit={onSubmitForm}
          className="bg-surface border border-line-subtle rounded-md p-5 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="rfi-pkg" className="block text-[12px] font-medium text-ink-secondary mb-1">
                Package
              </label>
              <select
                id="rfi-pkg"
                value={packageId}
                onChange={(e) => setPackageId(Number(e.target.value))}
                className="w-full rounded-sm border border-line-strong bg-elevated px-3 py-2 text-[13px] text-ink-primary"
                required
              >
                {packagesQuery.data?.packages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="rfi-layer" className="block text-[12px] font-medium text-ink-secondary mb-1">
                Pavement Layer
              </label>
              <select
                id="rfi-layer"
                value={layerId}
                onChange={(e) => setLayerId(Number(e.target.value))}
                className="w-full rounded-sm border border-line-strong bg-elevated px-3 py-2 text-[13px] text-ink-primary"
                required
              >
                {sortedLayers.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.seq}. {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="rfi-from" className="block text-[12px] font-medium text-ink-secondary mb-1">
                From Chainage (__+___)
              </label>
              <input
                id="rfi-from"
                type="text"
                value={fromStr}
                onChange={(e) => setFromStr(maskChainageInput(e.target.value))}
                placeholder="10+000"
                pattern="\d+\+\d{3}"
                required
                className="w-full rounded-sm border border-line-strong bg-elevated px-3 py-2 text-[14px] font-mono-num text-ink-primary"
              />
            </div>
            <div>
              <label htmlFor="rfi-to" className="block text-[12px] font-medium text-ink-secondary mb-1">
                To Chainage (__+___)
              </label>
              <input
                id="rfi-to"
                type="text"
                value={toStr}
                onChange={(e) => setToStr(maskChainageInput(e.target.value))}
                placeholder="10+500"
                pattern="\d+\+\d{3}"
                required
                className="w-full rounded-sm border border-line-strong bg-elevated px-3 py-2 text-[14px] font-mono-num text-ink-primary"
              />
            </div>
          </div>

          {parsedRange.error && (
            <div className="text-[12px] text-[var(--status-rejected-fg)] font-medium">
              {parsedRange.error}
            </div>
          )}

          {/* Live Layer-Check Preview */}
          {livePreview && !parsedRange.error && (
            <div className="p-3.5 rounded-sm border border-line-subtle bg-elevated space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-wider text-ink-secondary">
                  Live Layer-Below Check ({livePreview.lowerLayerName})
                </span>
                {livePreview.missing.length === 0 ? (
                  <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--status-approved-fg)]">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Full stretch approved
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--status-rejected-fg)]">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {livePreview.missing.length} missing stretch(es)
                  </span>
                )}
              </div>

              <MiniStrip
                startM={parsedRange.startM}
                endM={parsedRange.endM}
                missing={livePreview.missing}
                requiredLayerName={livePreview.lowerLayerName}
              />

              {livePreview.missing.length > 0 && (
                <div className="text-[12px] text-[var(--status-rejected-fg)] space-y-0.5">
                  {livePreview.missing.map((m, idx) => (
                    <div key={idx} className="font-mono">
                      • {livePreview.lowerLayerName} not approved on {formatChainage(m.startM)} to{' '}
                      {formatChainage(m.endM)}
                    </div>
                  ))}
                </div>
              )}

              {lowerCuringHours > 0 && livePreview.missing.length === 0 && (
                <div className="flex items-center gap-1.5 text-[12px] text-[var(--status-curing-fg)]">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Variant A Curing Rule: {livePreview.lowerLayerName} requires{' '}
                    <strong className="font-mono">{lowerCuringHours}h</strong> curing after approval
                    before submission.
                  </span>
                </div>
              )}
            </div>
          )}

          <div>
            <label htmlFor="rfi-desc" className="block text-[12px] font-medium text-ink-secondary mb-1">
              Work Description
            </label>
            <textarea
              id="rfi-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
              minLength={3}
              placeholder="Describe work ready for inspection (e.g. WMM laying, moisture & compaction check)"
              className="w-full rounded-sm border border-line-strong bg-elevated px-3 py-2 text-[13px] text-ink-primary"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2.5 pt-2 border-t border-line-subtle">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSave(false)}
              className="px-4 py-2 rounded-sm border border-line-strong bg-elevated hover:bg-muted text-[13px] font-medium text-ink-primary disabled:opacity-50"
            >
              Save as Draft
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-sm bg-accent hover:bg-accent-hover text-accent-text text-[13px] font-semibold disabled:opacity-50"
            >
              {submitting ? 'Submitting...' : 'Save & Submit'}
            </button>
          </div>
        </form>

        {/* Right: Summary Panel */}
        <aside className="bg-surface border border-line-subtle rounded-md p-4 space-y-3 text-[13px]">
          <div className="text-[12px] font-semibold uppercase tracking-wider text-ink-muted border-b border-line-subtle pb-2">
            Stretch Summary
          </div>
          <div className="flex justify-between">
            <span className="text-ink-secondary">Package Bounds</span>
            <span className="font-mono-num text-ink-primary">
              {activePkg ? formatRange(activePkg.start_m, activePkg.end_m) : '—'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-secondary">Target Layer</span>
            <span className="font-medium text-ink-primary">{activeLayer?.name ?? '—'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-secondary">Prerequisite Layer</span>
            <span className="font-medium text-ink-primary">
              {lowerLayer ? lowerLayer.name : 'None (Base Layer)'}
            </span>
          </div>
          <div className="flex justify-between pt-2 border-t border-line-subtle">
            <span className="text-ink-secondary">Requested Length</span>
            <span className="font-mono-num font-semibold text-ink-primary">
              {lengthM > 0 ? `${lengthM} m (${(lengthM / 1000).toFixed(3)} km)` : '—'}
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
