import { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronRight, GitBranch, X } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AttachmentsPanel } from '../components/AttachmentsPanel';
import { MiniStrip } from '../components/MiniStrip';
import { StatusBadge } from '../components/StatusBadge';
import { ApiError, apiFetch } from '../lib/api';
import { useAppState } from '../lib/appState';
import { useAuth } from '../lib/auth';
import { formatChainage, formatIST, formatRange, formatRfiNo, parseChainage } from '../lib/chainage';

interface RfiDetail {
  id: number;
  rfi_no: string;
  revision: number;
  package_id: number;
  package_code: string;
  layer_id: number;
  layer_name: string;
  start_m: number;
  end_m: number;
  status: string;
  contractor_name: string;
  engineer_name: string | null;
  decided_by_name: string | null;
  description: string;
  rejection_reason: string | null;
  inspection_notes: string | null;
  submitted_at: string | null;
  scheduled_for: string | null;
  scheduled_at: string | null;
  inspected_at: string | null;
  decided_at: string | null;
  created_at: string;
  version: number;
}

interface AuditEntry {
  id: string;
  actor_name: string | null;
  actor_role: string | null;
  action: string;
  old_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  at: string;
}

interface StripLayerResp {
  layerId: number;
  layerName: string;
  seq: number;
  segments: { startM: number; endM: number; status: string }[];
}

const STEPPER_STEPS = [
  { key: 'DRAFT', label: 'Draft' },
  { key: 'SUBMITTED', label: 'Submitted' },
  { key: 'SCHEDULED', label: 'Scheduled' },
  { key: 'INSPECTED', label: 'Inspected' },
  { key: 'DECISION', label: 'Decision' },
];

function getStepIndex(status: string): number {
  if (status === 'DRAFT') return 0;
  if (status === 'SUBMITTED') return 1;
  if (status === 'SCHEDULED') return 2;
  if (status === 'INSPECTED') return 3;
  return 4;
}

export function RfiDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { pushToast } = useAppState();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const detailQuery = useQuery({
    queryKey: ['rfi', id],
    queryFn: () =>
      apiFetch<{ rfi: RfiDetail; revisions: RfiDetail[]; audit: AuditEntry[] }>(`/rfis/${id}`),
    enabled: Boolean(id),
  });

  const rfi = detailQuery.data?.rfi;

  const stripQuery = useQuery({
    queryKey: ['strip', rfi?.package_id],
    queryFn: () =>
      apiFetch<{ strip: StripLayerResp[] }>(`/packages/${rfi!.package_id}/strip`),
    enabled: Boolean(rfi?.package_id),
  });

  const [actionError, setActionError] = useState<string | null>(null);
  const [layerDetails, setLayerDetails] = useState<{
    missing?: { startM: number; endM: number }[];
    requiredLayer?: { name: string };
  } | null>(null);
  const [conflictModalMsg, setConflictModalMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Edit draft state
  const [editFrom, setEditFrom] = useState('');
  const [editTo, setEditTo] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [isEditing, setIsEditing] = useState(false);

  // Engineer action states
  const [scheduledFor, setScheduledFor] = useState(() => {
    const d = new Date(Date.now() + 3600 * 1000);
    return d.toISOString().slice(0, 16);
  });
  const [inspectionNotes, setInspectionNotes] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [confirmApproveOpen, setConfirmApproveOpen] = useState(false);
  const [confirmRejectOpen, setConfirmRejectOpen] = useState(false);

  // Partly approve dialog state
  const [showPartly, setShowPartly] = useState(false);
  const [partStartM, setPartStartM] = useState(0);
  const [partEndM, setPartEndM] = useState(0);
  const [partFrom, setPartFrom] = useState('');
  const [partTo, setPartTo] = useState('');
  const [partReason, setPartReason] = useState('');

  useEffect(() => {
    if (rfi) {
      setEditFrom(formatChainage(rfi.start_m));
      setEditTo(formatChainage(rfi.end_m));
      setEditDesc(rfi.description);
      const mid = Math.max(rfi.start_m + 50, Math.floor((rfi.start_m + rfi.end_m) / 2 / 50) * 50);
      const clampedMid = Math.min(rfi.end_m, mid);
      setPartStartM(rfi.start_m);
      setPartEndM(clampedMid);
      setPartFrom(formatChainage(rfi.start_m));
      setPartTo(formatChainage(clampedMid));
    }
  }, [rfi]);

  // Keyboard shortcuts A / R for Engineer on INSPECTED RFI
  useEffect(() => {
    if (!rfi || user?.role !== 'ENGINEER' || rfi.status !== 'INSPECTED') return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setConfirmApproveOpen(true);
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        setConfirmRejectOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rfi, user]);

  const runAction = async (fn: () => Promise<unknown>, successMsg?: string) => {
    setActionError(null);
    setLayerDetails(null);
    setBusy(true);
    try {
      await fn();
      await queryClient.invalidateQueries({ queryKey: ['rfi', id] });
      await queryClient.invalidateQueries({ queryKey: ['rfis'] });
      await queryClient.invalidateQueries({ queryKey: ['strip'] });
      if (successMsg) pushToast('success', successMsg);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'CONCURRENT_MODIFICATION') {
          setConflictModalMsg(err.message);
        } else {
          setActionError(err.message);
          setLayerDetails((err.details as typeof layerDetails) ?? null);
        }
      } else {
        setActionError('Action failed');
      }
    } finally {
      setBusy(false);
    }
  };

  // Group audit entries by IST day
  const groupedAudit = useMemo(() => {
    const entries = detailQuery.data?.audit ?? [];
    const groups: { day: string; items: AuditEntry[] }[] = [];
    for (const entry of entries) {
      const day = new Date(entry.at).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
      const existing = groups.find((g) => g.day === day);
      if (existing) existing.items.push(entry);
      else groups.push({ day, items: [entry] });
    }
    return groups;
  }, [detailQuery.data?.audit]);

  // Layer below segments for "Position on road"
  const lowerLayerStrip = useMemo(() => {
    if (!rfi || !stripQuery.data?.strip) return null;
    const layers = [...stripQuery.data.strip].sort((a, b) => a.seq - b.seq);
    const idx = layers.findIndex((l) => l.layerId === rfi.layer_id);
    if (idx <= 0) return null;
    return layers[idx - 1];
  }, [rfi, stripQuery.data]);

  if (detailQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-md bg-muted animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-4">
          <div className="h-64 rounded-md bg-muted animate-pulse" />
          <div className="h-64 rounded-md bg-muted animate-pulse" />
        </div>
      </div>
    );
  }

  if (detailQuery.isError || !rfi) {
    return (
      <div className="p-5 rounded-md bg-[var(--status-rejected-bg)] border border-[var(--status-rejected-border)] text-[var(--status-rejected-fg)] text-[13px]">
        {(detailQuery.error as Error)?.message || 'RFI not found'}
      </div>
    );
  }

  const activeStep = getStepIndex(rfi.status);
  const lengthM = rfi.end_m - rfi.start_m;

  // Partial approval preview
  let partPreview: {
    approved: string;
    approvedLen: number;
    returned: { range: string; len: number }[];
  } | null = null;
  if (showPartly) {
    try {
      const aStart = parseChainage(partFrom);
      const aEnd = parseChainage(partTo);
      if (aStart < aEnd && aStart >= rfi.start_m && aEnd <= rfi.end_m) {
        const returned: { range: string; len: number }[] = [];
        if (aStart > rfi.start_m) {
          returned.push({ range: formatRange(rfi.start_m, aStart), len: aStart - rfi.start_m });
        }
        if (aEnd < rfi.end_m) {
          returned.push({ range: formatRange(aEnd, rfi.end_m), len: rfi.end_m - aEnd });
        }
        partPreview = {
          approved: formatRange(aStart, aEnd),
          approvedLen: aEnd - aStart,
          returned,
        };
      }
    } catch {
      partPreview = null;
    }
  }

  const hasContractorBar =
    user?.role === 'CONTRACTOR' && (rfi.status === 'DRAFT' || rfi.status === 'REJECTED');
  const hasEngineerBar =
    user?.role === 'ENGINEER' &&
    (rfi.status === 'SUBMITTED' || rfi.status === 'SCHEDULED' || rfi.status === 'INSPECTED');

  return (
    <div className="space-y-4 pb-20">
      {/* 409 Concurrent Modification Modal */}
      <Dialog.Root
        open={Boolean(conflictModalMsg)}
        onOpenChange={(o) => !o && setConflictModalMsg(null)}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed left-1/2 top-1/2 z-50 w-[92vw] max-w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-md border border-[var(--status-rejected-border)] bg-elevated p-5 shadow-[var(--shadow-overlay)] space-y-4"
          >
            <Dialog.Title className="text-[16px] font-semibold text-[var(--status-rejected-fg)]">
              Concurrent Modification Detected
            </Dialog.Title>
            <p className="text-[13px] text-ink-primary">{conflictModalMsg}</p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setConflictModalMsg(null);
                  void detailQuery.refetch();
                }}
                className="px-4 py-2 rounded-sm bg-accent hover:bg-accent-hover text-accent-text text-[13px] font-semibold"
              >
                Refresh RFI
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Confirm Approve Modal */}
      <Dialog.Root open={confirmApproveOpen} onOpenChange={setConfirmApproveOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed left-1/2 top-1/2 z-50 w-[92vw] max-w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-md border border-line-strong bg-elevated p-5 shadow-[var(--shadow-overlay)] space-y-4"
          >
            <Dialog.Title className="text-[16px] font-semibold text-ink-primary">
              Confirm Full Approval
            </Dialog.Title>
            <p className="text-[13px] text-ink-secondary">
              Approve <span className="font-mono font-semibold text-ink-primary">{formatRfiNo(rfi.rfi_no, rfi.revision)}</span>{' '}
              for <span className="font-semibold">{rfi.layer_name}</span> on{' '}
              <span className="font-mono">{formatRange(rfi.start_m, rfi.end_m)}</span> ({lengthM} m)?
              This updates <code className="font-mono">approved_stretches</code> immediately.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmApproveOpen(false)}
                className="px-3 py-1.5 rounded-sm border border-line-strong text-[13px] text-ink-secondary hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirmApproveOpen(false);
                  void runAction(
                    () =>
                      apiFetch(`/rfis/${rfi.id}/approve`, {
                        method: 'POST',
                        body: JSON.stringify({ version: rfi.version }),
                      }),
                    'RFI approved',
                  );
                }}
                className="px-4 py-1.5 rounded-sm bg-[var(--status-approved-fill)] text-white text-[13px] font-semibold"
              >
                Confirm Approve
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Confirm Reject Modal */}
      <Dialog.Root open={confirmRejectOpen} onOpenChange={setConfirmRejectOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed left-1/2 top-1/2 z-50 w-[92vw] max-w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-md border border-line-strong bg-elevated p-5 shadow-[var(--shadow-overlay)] space-y-4"
          >
            <Dialog.Title className="text-[16px] font-semibold text-[var(--status-rejected-fg)]">
              Return RFI for Correction
            </Dialog.Title>
            <div>
              <label className="block text-[12px] font-medium text-ink-secondary mb-1">
                Rejection / Correction Reason
              </label>
              <textarea
                rows={3}
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Describe non-conformance or test failure..."
                className="w-full rounded-sm border border-line-strong bg-surface px-3 py-2 text-[13px] text-ink-primary"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmRejectOpen(false)}
                className="px-3 py-1.5 rounded-sm border border-line-strong text-[13px] text-ink-secondary hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || rejectionReason.trim().length < 2}
                onClick={() => {
                  setConfirmRejectOpen(false);
                  void runAction(
                    () =>
                      apiFetch(`/rfis/${rfi.id}/reject`, {
                        method: 'POST',
                        body: JSON.stringify({ version: rfi.version, reason: rejectionReason }),
                      }),
                    'RFI returned for correction',
                  );
                }}
                className="px-4 py-1.5 rounded-sm bg-[var(--status-rejected-fill)] text-white text-[13px] font-semibold disabled:opacity-40"
              >
                Confirm Return
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Partly Approve Dialog with Draggable / Synced Range Selector */}
      <Dialog.Root open={showPartly} onOpenChange={setShowPartly}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed left-1/2 top-1/2 z-50 w-[94vw] max-w-[560px] -translate-x-1/2 -translate-y-1/2 rounded-md border border-line-strong bg-elevated p-5 shadow-[var(--shadow-overlay)] space-y-4"
          >
            <div className="flex items-center justify-between border-b border-line-subtle pb-3">
              <Dialog.Title className="text-[16px] font-semibold text-ink-primary">
                Partly Approve Stretch
              </Dialog.Title>
              <Dialog.Close asChild>
                <button type="button" aria-label="Close" className="p-1 text-ink-muted hover:text-ink-primary">
                  <X className="w-4 h-4" />
                </button>
              </Dialog.Close>
            </div>

            <div className="text-[12px] text-ink-secondary">
              Select the sub-stretch within{' '}
              <span className="font-mono font-semibold text-ink-primary">
                {formatRange(rfi.start_m, rfi.end_m)}
              </span>{' '}
              to approve. Remaining stretch(es) become Draft revision(s).
            </div>

            {/* Visual Range Bar + Sliders */}
            <div className="space-y-2 bg-surface p-3 rounded-sm border border-line-subtle">
              <div className="relative h-7 rounded-sm bg-[var(--status-rejected-fill)] overflow-hidden">
                {partEndM > partStartM && (
                  <div
                    style={{
                      left: `${((partStartM - rfi.start_m) / lengthM) * 100}%`,
                      width: `${((partEndM - partStartM) / lengthM) * 100}%`,
                      backgroundColor: 'var(--status-approved-fill)',
                    }}
                    className="absolute top-0 bottom-0"
                  />
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-mono text-ink-muted mb-1">
                    Approved Start ({formatChainage(partStartM)})
                  </label>
                  <input
                    type="range"
                    min={rfi.start_m}
                    max={Math.max(rfi.start_m, partEndM - 10)}
                    step={10}
                    value={partStartM}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setPartStartM(val);
                      setPartFrom(formatChainage(val));
                    }}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-ink-muted mb-1">
                    Approved End ({formatChainage(partEndM)})
                  </label>
                  <input
                    type="range"
                    min={Math.min(rfi.end_m, partStartM + 10)}
                    max={rfi.end_m}
                    step={10}
                    value={partEndM}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setPartEndM(val);
                      setPartTo(formatChainage(val));
                    }}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-medium text-ink-secondary mb-1">
                  Approved From
                </label>
                <input
                  type="text"
                  value={partFrom}
                  onChange={(e) => {
                    setPartFrom(e.target.value);
                    try {
                      const parsed = parseChainage(e.target.value);
                      if (parsed >= rfi.start_m && parsed < partEndM) setPartStartM(parsed);
                    } catch {
                      // ignore partial typing
                    }
                  }}
                  className="w-full rounded-sm border border-line-strong bg-surface px-3 py-1.5 text-[13px] font-mono"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-ink-secondary mb-1">
                  Approved To
                </label>
                <input
                  type="text"
                  value={partTo}
                  onChange={(e) => {
                    setPartTo(e.target.value);
                    try {
                      const parsed = parseChainage(e.target.value);
                      if (parsed <= rfi.end_m && parsed > partStartM) setPartEndM(parsed);
                    } catch {
                      // ignore partial typing
                    }
                  }}
                  className="w-full rounded-sm border border-line-strong bg-surface px-3 py-1.5 text-[13px] font-mono"
                />
              </div>
            </div>

            {partPreview ? (
              <div className="p-3 rounded-sm bg-surface border border-line-subtle text-[12px] space-y-1">
                <div className="flex items-center justify-between text-[var(--status-approved-fg)]">
                  <span>Approved stretch: <strong className="font-mono">{partPreview.approved}</strong></span>
                  <span className="font-mono font-semibold">{partPreview.approvedLen} m</span>
                </div>
                {partPreview.returned.map((ret) => (
                  <div key={ret.range} className="flex items-center justify-between text-[var(--status-rejected-fg)]">
                    <span>Returned for correction: <strong className="font-mono">{ret.range}</strong></span>
                    <span className="font-mono font-semibold">{ret.len} m</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[12px] text-[var(--status-rejected-fg)]">
                Enter a valid sub-range strictly inside {formatRange(rfi.start_m, rfi.end_m)}.
              </div>
            )}

            <div>
              <label className="block text-[12px] font-medium text-ink-secondary mb-1">
                Reason for Returning Remainder
              </label>
              <input
                type="text"
                value={partReason}
                onChange={(e) => setPartReason(e.target.value)}
                placeholder="e.g. Compaction failed beyond 10+300"
                className="w-full rounded-sm border border-line-strong bg-surface px-3 py-1.5 text-[13px]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-line-subtle">
              <button
                type="button"
                onClick={() => setShowPartly(false)}
                className="px-3 py-1.5 rounded-sm border border-line-strong text-[13px] text-ink-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || !partPreview || partReason.trim().length < 2}
                onClick={() =>
                  void runAction(async () => {
                    await apiFetch(`/rfis/${rfi.id}/partly-approve`, {
                      method: 'POST',
                      body: JSON.stringify({
                        version: rfi.version,
                        approvedFrom: partFrom,
                        approvedTo: partTo,
                        reason: partReason,
                      }),
                    });
                    setShowPartly(false);
                  }, 'RFI partly approved and remainder returned as Draft')
                }
                className="px-4 py-1.5 rounded-sm bg-accent hover:bg-accent-hover text-accent-text text-[13px] font-semibold disabled:opacity-40"
              >
                Confirm Partial Approval
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Two-Column Content */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-4 items-start">
        {/* Left Column */}
        <div className="space-y-4">
          {/* Header & Stepper */}
          <div className="bg-surface border border-line-subtle rounded-md p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h1 className="text-[20px] font-semibold font-mono-num text-ink-primary">
                    {formatRfiNo(rfi.rfi_no, rfi.revision)}
                  </h1>
                  <span className="px-1.5 py-0.5 rounded-sm bg-muted border border-line-subtle text-[11px] font-mono text-ink-secondary">
                    REV {rfi.revision}
                  </span>
                  <StatusBadge status={rfi.status} />
                </div>
                <p className="text-[13px] text-ink-secondary mt-1">
                  <span className="font-mono font-semibold text-ink-primary">{rfi.package_code}</span> · Layer:{' '}
                  <strong className="text-ink-primary">{rfi.layer_name}</strong> · Chainage:{' '}
                  <span className="font-mono-num font-semibold text-ink-primary">
                    {formatRange(rfi.start_m, rfi.end_m)}
                  </span>{' '}
                  <span className="font-mono text-ink-muted">({lengthM} m)</span>
                </p>
              </div>
              <div className="text-[12px] font-mono text-ink-muted text-right">
                <div>VER {rfi.version}</div>
                <div>{formatIST(rfi.created_at)}</div>
              </div>
            </div>

            {/* Status Stepper */}
            <div className="pt-3 border-t border-line-subtle">
              <div className="flex items-center justify-between gap-1 overflow-x-auto">
                {STEPPER_STEPS.map((step, idx) => {
                  const done = idx < activeStep || (idx === 4 && activeStep === 4);
                  const current = idx === activeStep;
                  const rejectedFinal = idx === 4 && rfi.status === 'REJECTED';
                  return (
                    <div key={step.key} className="flex items-center flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-mono shrink-0 border ${
                            rejectedFinal
                              ? 'bg-[var(--status-rejected-bg)] border-[var(--status-rejected-border)] text-[var(--status-rejected-fg)]'
                              : done
                                ? 'bg-[var(--status-approved-bg)] border-[var(--status-approved-border)] text-[var(--status-approved-fg)]'
                                : current
                                  ? 'bg-accent-subtle border-accent text-accent-fg font-semibold'
                                  : 'bg-muted border-line-subtle text-ink-muted'
                          }`}
                        >
                          {done && !rejectedFinal ? <Check className="w-3 h-3" /> : idx + 1}
                        </span>
                        <span
                          className={`text-[12px] truncate ${
                            current ? 'font-semibold text-ink-primary' : 'text-ink-secondary'
                          }`}
                        >
                          {idx === 4 && rfi.status !== 'INSPECTED' && activeStep === 4
                            ? rfi.status === 'REJECTED'
                              ? 'Returned'
                              : rfi.status === 'PARTLY_APPROVED'
                                ? 'Partly Approved'
                                : 'Approved'
                            : step.label}
                        </span>
                      </div>
                      {idx < STEPPER_STEPS.length - 1 && (
                        <ChevronRight className="w-3.5 h-3.5 text-ink-muted mx-1 shrink-0" />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Metadata Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-line-subtle text-[13px]">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-ink-muted">Contractor</div>
                <div className="font-medium text-ink-primary mt-0.5">{rfi.contractor_name}</div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wider text-ink-muted">Submitted</div>
                <div className="font-mono-num text-[12px] text-ink-primary mt-0.5">
                  {formatIST(rfi.submitted_at)}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wider text-ink-muted">Scheduled For</div>
                <div className="font-mono-num text-[12px] text-ink-primary mt-0.5">
                  {formatIST(rfi.scheduled_for)}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wider text-ink-muted">
                  Engineer / Decided By
                </div>
                <div className="font-medium text-ink-primary mt-0.5">
                  {rfi.decided_by_name ?? rfi.engineer_name ?? '—'}
                </div>
              </div>
            </div>

            {/* Description & Notes */}
            <div className="pt-3 border-t border-line-subtle space-y-2.5 text-[13px]">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-ink-muted">
                  Work Description
                </div>
                <div className="text-ink-primary mt-0.5">{rfi.description}</div>
              </div>
              {rfi.inspection_notes && (
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-ink-muted">
                    Inspection Notes
                  </div>
                  <div className="text-ink-primary mt-0.5">{rfi.inspection_notes}</div>
                </div>
              )}
              {rfi.rejection_reason && (
                <div className="p-3 rounded-sm bg-[var(--status-rejected-bg)] border border-[var(--status-rejected-border)] text-[var(--status-rejected-fg)]">
                  <strong className="font-semibold">Returned for Correction:</strong>{' '}
                  {rfi.rejection_reason}
                </div>
              )}
            </div>
          </div>

          {/* Action Error Banner */}
          {actionError && (
            <div
              role="alert"
              className="p-4 rounded-md bg-[var(--status-rejected-bg)] border border-[var(--status-rejected-border)] text-[var(--status-rejected-fg)]"
            >
              <div className="font-semibold text-[13px]">{actionError}</div>
              {layerDetails?.missing && layerDetails.missing.length > 0 && (
                <>
                  <ul className="mt-2 list-disc list-inside text-[12px] font-mono">
                    {layerDetails.missing.map((m, i) => (
                      <li key={i}>
                        {formatChainage(m.startM)} to {formatChainage(m.endM)}
                      </li>
                    ))}
                  </ul>
                  <MiniStrip
                    startM={rfi.start_m}
                    endM={rfi.end_m}
                    missing={layerDetails.missing}
                    requiredLayerName={layerDetails.requiredLayer?.name}
                  />
                </>
              )}
            </div>
          )}

          {/* Inline Draft Editor */}
          {user?.role === 'CONTRACTOR' && rfi.status === 'DRAFT' && isEditing && (
            <div className="bg-surface border border-line-subtle rounded-md p-5 space-y-3">
              <div className="text-[14px] font-semibold text-ink-primary">Edit Draft Stretch</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={editFrom}
                  onChange={(e) => setEditFrom(e.target.value)}
                  className="rounded-sm border border-line-strong bg-elevated px-3 py-1.5 text-[13px] font-mono"
                  placeholder="From (e.g. 10+000)"
                />
                <input
                  type="text"
                  value={editTo}
                  onChange={(e) => setEditTo(e.target.value)}
                  className="rounded-sm border border-line-strong bg-elevated px-3 py-1.5 text-[13px] font-mono"
                  placeholder="To (e.g. 10+500)"
                />
              </div>
              <textarea
                rows={2}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                className="w-full rounded-sm border border-line-strong bg-elevated px-3 py-1.5 text-[13px]"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction(async () => {
                      await apiFetch(`/rfis/${rfi.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({
                          version: rfi.version,
                          from: editFrom,
                          to: editTo,
                          description: editDesc,
                        }),
                      });
                      setIsEditing(false);
                    }, 'Draft updated')
                  }
                  className="px-3.5 py-1.5 rounded-sm bg-accent text-accent-text text-[13px] font-semibold"
                >
                  Save Changes
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="px-3.5 py-1.5 rounded-sm border border-line-strong text-[13px] text-ink-secondary"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Engineer Inspection Form (when SCHEDULED or SUBMITTED) */}
          {user?.role === 'ENGINEER' && rfi.status === 'SUBMITTED' && (
            <div className="bg-surface border border-line-subtle rounded-md p-5 space-y-3">
              <div className="text-[14px] font-semibold text-ink-primary">Schedule Inspection</div>
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-[12px] text-ink-secondary mb-1">
                    Inspection Date &amp; Time
                  </label>
                  <input
                    type="datetime-local"
                    value={scheduledFor}
                    onChange={(e) => setScheduledFor(e.target.value)}
                    className="rounded-sm border border-line-strong bg-elevated px-3 py-1.5 text-[13px] font-mono"
                  />
                </div>
              </div>
            </div>
          )}

          {user?.role === 'ENGINEER' && rfi.status === 'SCHEDULED' && (
            <div className="bg-surface border border-line-subtle rounded-md p-5 space-y-3">
              <label className="block text-[14px] font-semibold text-ink-primary">
                Record Site Inspection Notes
              </label>
              <textarea
                rows={3}
                value={inspectionNotes}
                onChange={(e) => setInspectionNotes(e.target.value)}
                placeholder="Enter field density, level check, and visual observations..."
                className="w-full rounded-sm border border-line-strong bg-elevated px-3 py-2 text-[13px]"
              />
            </div>
          )}

          {/* Attachments Gallery & Upload (B5) */}
          <AttachmentsPanel
            rfiId={rfi.id}
            canUpload={
              (user?.role === 'CONTRACTOR' && (rfi.status === 'DRAFT' || rfi.status === 'SUBMITTED')) ||
              (user?.role === 'ENGINEER' && (rfi.status === 'SCHEDULED' || rfi.status === 'INSPECTED'))
            }
            stage={user?.role === 'ENGINEER' ? 'INSPECTION' : 'SUBMISSION'}
          />
        </div>

        {/* Right Column: Road Position, Revision Tree, Audit Timeline */}
        <div className="space-y-4">
          {/* Position on Road */}
          <div className="bg-surface border border-line-subtle rounded-md p-4 space-y-2.5">
            <div className="text-[12px] font-semibold uppercase tracking-wider text-ink-muted">
              Position on Road (0–20 km)
            </div>
            <div className="space-y-1.5">
              <div className="text-[11px] font-mono text-ink-secondary flex justify-between">
                <span>{rfi.layer_name} (this RFI)</span>
                <span>{formatRange(rfi.start_m, rfi.end_m)}</span>
              </div>
              <div className="h-3.5 rounded-[2px] bg-muted border border-line-subtle relative overflow-hidden">
                <div
                  style={{
                    left: `${(rfi.start_m / 20000) * 100}%`,
                    width: `${Math.max(1.5, ((rfi.end_m - rfi.start_m) / 20000) * 100)}%`,
                    backgroundColor: 'var(--accent)',
                  }}
                  className="absolute top-0 bottom-0"
                />
              </div>
              {lowerLayerStrip && (
                <>
                  <div className="text-[11px] font-mono text-ink-muted pt-1">
                    Layer below: {lowerLayerStrip.layerName}
                  </div>
                  <div className="h-3 rounded-[2px] bg-muted border border-line-subtle relative overflow-hidden">
                    {lowerLayerStrip.segments
                      .filter((s) => s.status === 'APPROVED')
                      .map((s, i) => (
                        <div
                          key={i}
                          style={{
                            left: `${(s.startM / 20000) * 100}%`,
                            width: `${((s.endM - s.startM) / 20000) * 100}%`,
                            backgroundColor: 'var(--status-approved-fill)',
                          }}
                          className="absolute top-0 bottom-0"
                        />
                      ))}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Revision Tree */}
          <div className="bg-surface border border-line-subtle rounded-md p-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-ink-muted">
              <GitBranch className="w-3.5 h-3.5" />
              <span>Revision Tree</span>
            </div>
            <div className="space-y-1.5">
              {(detailQuery.data?.revisions ?? []).map((rev) => (
                <Link
                  key={rev.id}
                  to={`/rfis/${rev.id}`}
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-sm border text-[12px] transition-colors ${
                    rev.id === rfi.id
                      ? 'bg-accent-subtle border-accent text-ink-primary font-medium'
                      : 'bg-elevated border-line-subtle text-ink-secondary hover:bg-muted'
                  }`}
                >
                  <div>
                    <div className="font-mono font-semibold">
                      {formatRfiNo(rev.rfi_no, rev.revision)}
                    </div>
                    <div className="font-mono text-[11px] text-ink-muted">
                      {formatRange(rev.start_m, rev.end_m)}
                    </div>
                  </div>
                  <StatusBadge status={rev.status} />
                </Link>
              ))}
            </div>
          </div>

          {/* Audit Timeline */}
          <div className="bg-surface border border-line-subtle rounded-md p-4 space-y-3">
            <div className="text-[12px] font-semibold uppercase tracking-wider text-ink-muted">
              Audit Timeline (IST)
            </div>
            <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
              {groupedAudit.map((group) => (
                <div key={group.day} className="space-y-1.5">
                  <div className="text-[11px] font-mono font-semibold text-ink-muted sticky top-0 bg-surface py-0.5">
                    {group.day}
                  </div>
                  {group.items.map((a) => (
                    <div
                      key={a.id}
                      className="pl-2.5 border-l-2 border-line-strong text-[12px] space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-ink-primary">{a.action}</span>
                        <span className="font-mono text-[11px] text-ink-muted">
                          {new Date(a.at).toLocaleTimeString('en-IN', {
                            timeZone: 'Asia/Kolkata',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <div className="text-ink-secondary">
                        {a.actor_name ?? 'System'}
                        {a.actor_role ? ` (${a.actor_role})` : ''}
                      </div>
                      {a.new_value && (
                        <div className="font-mono text-[11px] text-ink-muted truncate">
                          {Object.entries(a.new_value)
                            .map(([k, v]) => `${k}: ${String(v)}`)
                            .join(' · ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Sticky Bottom Action Bar */}
      {(hasContractorBar || hasEngineerBar) && (
        <div className="fixed bottom-0 left-0 right-0 z-30 bg-elevated border-t border-line-strong px-4 py-2.5 shadow-[var(--shadow-sm)]">
          <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="text-[12px] font-mono text-ink-secondary">
              {formatRfiNo(rfi.rfi_no, rfi.revision)} · {rfi.layer_name} ·{' '}
              {formatRange(rfi.start_m, rfi.end_m)}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {user?.role === 'CONTRACTOR' && rfi.status === 'DRAFT' && !isEditing && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setIsEditing(true)}
                    className="px-3.5 py-1.5 rounded-sm border border-line-strong bg-surface hover:bg-muted text-[13px] font-medium"
                  >
                    Edit Draft
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () =>
                          apiFetch(`/rfis/${rfi.id}/submit`, {
                            method: 'POST',
                            body: JSON.stringify({ version: rfi.version }),
                          }),
                        'RFI submitted for inspection',
                      )
                    }
                    className="px-4 py-1.5 rounded-sm bg-accent hover:bg-accent-hover text-accent-text text-[13px] font-semibold"
                  >
                    Submit RFI
                  </button>
                </>
              )}

              {user?.role === 'CONTRACTOR' && rfi.status === 'REJECTED' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction(async () => {
                      const res = await apiFetch<{ rfi: { id: number } }>(
                        `/rfis/${rfi.id}/resubmit`,
                        {
                          method: 'POST',
                          body: JSON.stringify({ version: rfi.version }),
                        },
                      );
                      navigate(`/rfis/${res.rfi.id}`);
                    }, 'Created new Draft revision')
                  }
                  className="px-4 py-1.5 rounded-sm bg-accent hover:bg-accent-hover text-accent-text text-[13px] font-semibold"
                >
                  Correct &amp; Resubmit
                </button>
              )}

              {user?.role === 'ENGINEER' && rfi.status === 'SUBMITTED' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction(
                      () =>
                        apiFetch(`/rfis/${rfi.id}/schedule`, {
                          method: 'POST',
                          body: JSON.stringify({
                            version: rfi.version,
                            scheduledFor: new Date(scheduledFor).toISOString(),
                          }),
                        }),
                      'Inspection scheduled',
                    )
                  }
                  className="px-4 py-1.5 rounded-sm bg-accent hover:bg-accent-hover text-accent-text text-[13px] font-semibold"
                >
                  Schedule Inspection
                </button>
              )}

              {user?.role === 'ENGINEER' && rfi.status === 'SCHEDULED' && (
                <button
                  type="button"
                  disabled={busy || inspectionNotes.trim().length < 2}
                  onClick={() =>
                    void runAction(
                      () =>
                        apiFetch(`/rfis/${rfi.id}/inspect`, {
                          method: 'POST',
                          body: JSON.stringify({
                            version: rfi.version,
                            inspectionNotes,
                          }),
                        }),
                      'Inspection recorded',
                    )
                  }
                  className="px-4 py-1.5 rounded-sm bg-accent hover:bg-accent-hover text-accent-text text-[13px] font-semibold disabled:opacity-40"
                >
                  Record Inspection
                </button>
              )}

              {user?.role === 'ENGINEER' && rfi.status === 'INSPECTED' && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmRejectOpen(true)}
                    className="px-3.5 py-1.5 rounded-sm bg-[var(--status-rejected-fill)] text-white text-[13px] font-semibold"
                  >
                    Return (R)
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowPartly(true)}
                    className="px-3.5 py-1.5 rounded-sm border border-line-strong bg-surface hover:bg-muted text-[13px] font-semibold text-ink-primary"
                  >
                    Partly Approve…
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmApproveOpen(true)}
                    className="px-4 py-1.5 rounded-sm bg-[var(--status-approved-fill)] text-white text-[13px] font-semibold"
                  >
                    Approve Full (A)
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
