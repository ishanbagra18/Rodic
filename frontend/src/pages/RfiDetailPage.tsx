import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { MiniStrip } from '../components/MiniStrip';
import { StatusBadge } from '../components/StatusBadge';
import { ApiError, apiFetch } from '../lib/api';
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

export function RfiDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const detailQuery = useQuery({
    queryKey: ['rfi', id],
    queryFn: () =>
      apiFetch<{ rfi: RfiDetail; revisions: RfiDetail[]; audit: AuditEntry[] }>(`/rfis/${id}`),
    enabled: Boolean(id),
  });

  const [actionError, setActionError] = useState<string | null>(null);
  const [layerDetails, setLayerDetails] = useState<{
    missing?: { startM: number; endM: number }[];
    requiredLayer?: { name: string };
  } | null>(null);
  const [conflictModalMsg, setConflictModalMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Action form states
  const [editFrom, setEditFrom] = useState('');
  const [editTo, setEditTo] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [isEditing, setIsEditing] = useState(false);

  const [scheduledFor, setScheduledFor] = useState(() => {
    const d = new Date(Date.now() + 3600 * 1000);
    return d.toISOString().slice(0, 16);
  });
  const [inspectionNotes, setInspectionNotes] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [partFrom, setPartFrom] = useState('');
  const [partTo, setPartTo] = useState('');
  const [partReason, setPartReason] = useState('');
  const [showPartly, setShowPartly] = useState(false);

  const rfi = detailQuery.data?.rfi;

  useEffect(() => {
    if (rfi) {
      setEditFrom(formatChainage(rfi.start_m));
      setEditTo(formatChainage(rfi.end_m));
      setEditDesc(rfi.description);
      setPartFrom(formatChainage(rfi.start_m));
      setPartTo(
        formatChainage(
          Math.max(rfi.start_m + 100, Math.floor((rfi.start_m + rfi.end_m) / 2)),
        ),
      );
    }
  }, [rfi]);

  const runAction = async (fn: () => Promise<unknown>) => {
    setActionError(null);
    setLayerDetails(null);
    setBusy(true);
    try {
      await fn();
      await queryClient.invalidateQueries({ queryKey: ['rfi', id] });
      await queryClient.invalidateQueries({ queryKey: ['rfis'] });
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

  if (detailQuery.isLoading) {
    return <div className="p-8 text-center text-sm text-slate-500">Loading RFI...</div>;
  }
  if (detailQuery.isError || !rfi) {
    return (
      <div className="p-6 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
        {(detailQuery.error as Error)?.message || 'RFI not found'}
      </div>
    );
  }

  // Live preview for partial approval
  let partPreview: { approved: string; returned: string[] } | null = null;
  if (showPartly) {
    try {
      const aStart = parseChainage(partFrom);
      const aEnd = parseChainage(partTo);
      if (aStart < aEnd && aStart >= rfi.start_m && aEnd <= rfi.end_m) {
        const returned: string[] = [];
        if (aStart > rfi.start_m) returned.push(formatRange(rfi.start_m, aStart));
        if (aEnd < rfi.end_m) returned.push(formatRange(aEnd, rfi.end_m));
        partPreview = { approved: formatRange(aStart, aEnd), returned };
      }
    } catch {
      partPreview = null;
    }
  }

  return (
    <div className="space-y-6">
      {/* 409 Concurrent Modification Modal */}
      {conflictModalMsg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-rose-700">Concurrent Modification</h3>
            <p className="text-sm text-slate-700">{conflictModalMsg}</p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setConflictModalMsg(null);
                  void detailQuery.refetch();
                }}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium"
              >
                Refresh RFI
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="bg-white rounded-xl border border-slate-200 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-slate-900">
                {formatRfiNo(rfi.rfi_no, rfi.revision)}
              </h1>
              <StatusBadge status={rfi.status} />
            </div>
            <p className="text-sm text-slate-600 mt-1">
              {rfi.package_code} · Layer: <strong>{rfi.layer_name}</strong> · Chainage:{' '}
              <span className="font-mono font-semibold">{formatRange(rfi.start_m, rfi.end_m)}</span>
            </p>
          </div>
          <div className="text-xs text-slate-500 text-right">
            <div>Version: {rfi.version}</div>
            <div>Created: {formatIST(rfi.created_at)}</div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-slate-100 text-sm">
          <div>
            <div className="text-xs text-slate-500">Contractor</div>
            <div className="font-medium text-slate-800">{rfi.contractor_name}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Submitted</div>
            <div className="font-medium text-slate-800">{formatIST(rfi.submitted_at)}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Scheduled For</div>
            <div className="font-medium text-slate-800">{formatIST(rfi.scheduled_for)}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Engineer / Decided By</div>
            <div className="font-medium text-slate-800">
              {rfi.decided_by_name ?? rfi.engineer_name ?? '—'}
            </div>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-slate-100 space-y-2 text-sm">
          <div>
            <span className="text-slate-500">Description: </span>
            <span className="text-slate-900">{rfi.description}</span>
          </div>
          {rfi.inspection_notes && (
            <div>
              <span className="text-slate-500">Inspection Notes: </span>
              <span className="text-slate-900">{rfi.inspection_notes}</span>
            </div>
          )}
          {rfi.rejection_reason && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">
              <strong>Rejection / Correction Reason:</strong> {rfi.rejection_reason}
            </div>
          )}
        </div>
      </div>

      {/* Action Error Banner */}
      {actionError && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800">
          <div className="font-semibold text-sm">{actionError}</div>
          {layerDetails?.missing && layerDetails.missing.length > 0 && (
            <>
              <ul className="mt-2 list-disc list-inside text-xs">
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

      {/* Contractor Actions */}
      {user?.role === 'CONTRACTOR' && (rfi.status === 'DRAFT' || rfi.status === 'REJECTED') && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Contractor Actions</h2>

          {rfi.status === 'DRAFT' && !isEditing && (
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => setIsEditing(true)}
                className="px-4 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-sm font-medium"
              >
                Edit Draft
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction(() =>
                    apiFetch(`/rfis/${rfi.id}/submit`, {
                      method: 'POST',
                      body: JSON.stringify({ version: rfi.version }),
                    }),
                  )
                }
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium"
              >
                Submit RFI
              </button>
            </div>
          )}

          {rfi.status === 'DRAFT' && isEditing && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={editFrom}
                  onChange={(e) => setEditFrom(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                  placeholder="From (e.g. 10+000)"
                />
                <input
                  type="text"
                  value={editTo}
                  onChange={(e) => setEditTo(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                  placeholder="To (e.g. 10+500)"
                />
              </div>
              <textarea
                rows={2}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
                    })
                  }
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium"
                >
                  Save Changes
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {rfi.status === 'REJECTED' && (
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
                })
              }
              className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium"
            >
              Correct &amp; Resubmit (Create New Revision)
            </button>
          )}
        </div>
      )}

      {/* Engineer Actions */}
      {user?.role === 'ENGINEER' &&
        (rfi.status === 'SUBMITTED' ||
          rfi.status === 'SCHEDULED' ||
          rfi.status === 'INSPECTED') && (
          <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Engineer Actions</h2>

            {rfi.status === 'SUBMITTED' && (
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Schedule Inspection Date &amp; Time
                  </label>
                  <input
                    type="datetime-local"
                    value={scheduledFor}
                    onChange={(e) => setScheduledFor(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction(() =>
                      apiFetch(`/rfis/${rfi.id}/schedule`, {
                        method: 'POST',
                        body: JSON.stringify({
                          version: rfi.version,
                          scheduledFor: new Date(scheduledFor).toISOString(),
                        }),
                      }),
                    )
                  }
                  className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium"
                >
                  Schedule Inspection
                </button>
              </div>
            )}

            {rfi.status === 'SCHEDULED' && (
              <div className="space-y-3">
                <label className="block text-xs font-medium text-slate-600">
                  Inspection Notes (Site Observations / Test Results)
                </label>
                <textarea
                  rows={3}
                  value={inspectionNotes}
                  onChange={(e) => setInspectionNotes(e.target.value)}
                  placeholder="Enter field density, level check, and visual observations..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  disabled={busy || inspectionNotes.trim().length < 2}
                  onClick={() =>
                    void runAction(() =>
                      apiFetch(`/rfis/${rfi.id}/inspect`, {
                        method: 'POST',
                        body: JSON.stringify({
                          version: rfi.version,
                          inspectionNotes,
                        }),
                      }),
                    )
                  }
                  className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium disabled:opacity-50"
                >
                  Record Inspection
                </button>
              </div>
            )}

            {rfi.status === 'INSPECTED' && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runAction(() =>
                        apiFetch(`/rfis/${rfi.id}/approve`, {
                          method: 'POST',
                          body: JSON.stringify({ version: rfi.version }),
                        }),
                      )
                    }
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium"
                  >
                    Approve Full Stretch
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPartly((v) => !v)}
                    className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-medium"
                  >
                    Partly Approve
                  </button>
                </div>

                {showPartly && (
                  <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 space-y-3">
                    <div className="text-sm font-semibold text-amber-900">
                      Partial Approval Sub-range
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Approved From</label>
                        <input
                          type="text"
                          value={partFrom}
                          onChange={(e) => setPartFrom(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Approved To</label>
                        <input
                          type="text"
                          value={partTo}
                          onChange={(e) => setPartTo(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono bg-white"
                        />
                      </div>
                    </div>
                    {partPreview && (
                      <div className="text-xs bg-white p-2.5 rounded border border-amber-200 space-y-1">
                        <div className="text-emerald-700 font-medium">
                          Approved part: {partPreview.approved}
                        </div>
                        <div className="text-rose-700 font-medium">
                          Returned for correction (new DRAFT revision):{' '}
                          {partPreview.returned.join(', ') || 'None (must be partial)'}
                        </div>
                      </div>
                    )}
                    <input
                      type="text"
                      value={partReason}
                      onChange={(e) => setPartReason(e.target.value)}
                      placeholder="Reason for rejecting remaining stretch (required)"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                    />
                    <button
                      type="button"
                      disabled={busy || partReason.trim().length < 2}
                      onClick={() =>
                        void runAction(() =>
                          apiFetch(`/rfis/${rfi.id}/partly-approve`, {
                            method: 'POST',
                            body: JSON.stringify({
                              version: rfi.version,
                              approvedFrom: partFrom,
                              approvedTo: partTo,
                              rejectionReason: partReason,
                            }),
                          }),
                        )
                      }
                      className="px-4 py-2 rounded-lg bg-amber-700 text-white text-sm font-medium disabled:opacity-50"
                    >
                      Confirm Partial Approval
                    </button>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 flex flex-wrap gap-3 items-center">
                  <input
                    type="text"
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder="Rejection reason (required to reject)"
                    className="flex-1 min-w-[240px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    disabled={busy || rejectionReason.trim().length < 2}
                    onClick={() =>
                      void runAction(() =>
                        apiFetch(`/rfis/${rfi.id}/reject`, {
                          method: 'POST',
                          body: JSON.stringify({
                            version: rfi.version,
                            rejectionReason,
                          }),
                        }),
                      )
                    }
                    className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-sm font-medium disabled:opacity-50"
                  >
                    Reject
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

      {/* Revision History */}
      <div className="bg-white rounded-xl border border-slate-200 p-6">
        <h2 className="text-base font-semibold text-slate-900 mb-3">Revision History</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Revision</th>
                <th className="px-3 py-2">Chainage</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Created (IST)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {detailQuery.data?.revisions.map((rev) => (
                <tr key={rev.id} className={rev.id === rfi.id ? 'bg-slate-50 font-medium' : ''}>
                  <td className="px-3 py-2">
                    <Link to={`/rfis/${rev.id}`} className="text-slate-900 hover:underline">
                      {formatRfiNo(rev.rfi_no, rev.revision)}
                    </Link>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {formatRange(rev.start_m, rev.end_m)}
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge status={rev.status} />
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-500">{formatIST(rev.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Timeline */}
      <div className="bg-white rounded-xl border border-slate-200 p-6">
        <h2 className="text-base font-semibold text-slate-900 mb-3">Audit Timeline</h2>
        <ol className="relative border-l border-slate-200 ml-3 space-y-4">
          {detailQuery.data?.audit.map((entry) => (
            <li key={entry.id} className="ml-5">
              <span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full bg-slate-400 border border-white" />
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold text-slate-900">{entry.action}</span>
                <span className="text-slate-500">
                  by {entry.actor_name ?? 'System'} ({entry.actor_role ?? 'SYSTEM'})
                </span>
                <span className="text-xs text-slate-400">{formatIST(entry.at)}</span>
              </div>
              {entry.new_value && (
                <pre className="mt-1 text-xs bg-slate-50 p-2 rounded border border-slate-200 overflow-x-auto text-slate-700">
                  {JSON.stringify(entry.new_value)}
                </pre>
              )}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
