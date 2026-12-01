import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CalendarClock, CheckCircle2, Clock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { StatusBadge } from '../components/StatusBadge';
import { ApiError, apiFetch } from '../lib/api';
import { useAppState } from '../lib/appState';
import { formatIST, formatRange, formatRfiNo } from '../lib/chainage';

interface QueueRfi {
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
  submitted_at: string | null;
  scheduled_for: string | null;
  version: number;
}

const SLA_HOURS = 48;

function SlaBadge({ submittedAt }: { submittedAt: string | null }) {
  if (!submittedAt) return <span className="text-ink-muted font-mono text-[12px]">—</span>;
  const elapsedH = (Date.now() - new Date(submittedAt).getTime()) / (1000 * 60 * 60);
  const diff = SLA_HOURS - elapsedH;
  if (diff < 0) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-[var(--status-rejected-bg)] text-[var(--status-rejected-fg)] border border-[var(--status-rejected-border)] font-mono-num text-[11px] font-semibold">
        <AlertCircle className="w-3 h-3" />
        Overdue by {Math.ceil(Math.abs(diff))} h
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-[var(--status-inspection-bg)] text-[var(--status-inspection-fg)] border border-[var(--status-inspection-border)] font-mono-num text-[11px] font-medium">
      <Clock className="w-3 h-3" />
      {Math.floor(diff)} h left
    </span>
  );
}

export function EngineerQueuePage() {
  const { selectedPackageId, pushToast } = useAppState();
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState<number | null>(null);

  const rfisQuery = useQuery({
    queryKey: ['queue-rfis', selectedPackageId],
    queryFn: () => {
      const qs = selectedPackageId ? `?package=${selectedPackageId}` : '';
      return apiFetch<{ rfis: QueueRfi[] }>(`/rfis${qs}`);
    },
  });

  const groups = useMemo(() => {
    const all = rfisQuery.data?.rfis ?? [];
    const byOldest = (a: QueueRfi, b: QueueRfi) =>
      new Date(a.submitted_at ?? 0).getTime() - new Date(b.submitted_at ?? 0).getTime();

    return [
      {
        id: 'SUBMITTED',
        title: 'To Schedule',
        subtitle: 'Submitted by contractor, awaiting inspection slot',
        items: all.filter((r) => r.status === 'SUBMITTED').sort(byOldest),
      },
      {
        id: 'SCHEDULED',
        title: 'Scheduled',
        subtitle: 'Inspection slot assigned, awaiting site observations',
        items: all.filter((r) => r.status === 'SCHEDULED').sort(byOldest),
      },
      {
        id: 'INSPECTED',
        title: 'To Decide',
        subtitle: 'Site inspection recorded, awaiting final decision',
        items: all.filter((r) => r.status === 'INSPECTED').sort(byOldest),
      },
    ];
  }, [rfisQuery.data]);

  const quickSchedule = async (rfi: QueueRfi) => {
    setBusyId(rfi.id);
    try {
      const slot = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
      await apiFetch(`/rfis/${rfi.id}/schedule`, {
        method: 'POST',
        body: JSON.stringify({ version: rfi.version, scheduledFor: slot }),
      });
      await queryClient.invalidateQueries({ queryKey: ['queue-rfis'] });
      await queryClient.invalidateQueries({ queryKey: ['rfis'] });
      pushToast('success', `${formatRfiNo(rfi.rfi_no, rfi.revision)} scheduled (+2h)`);
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Failed to schedule');
    } finally {
      setBusyId(null);
    }
  };

  const quickApprove = async (rfi: QueueRfi) => {
    setBusyId(rfi.id);
    try {
      await apiFetch(`/rfis/${rfi.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ version: rfi.version }),
      });
      await queryClient.invalidateQueries({ queryKey: ['queue-rfis'] });
      await queryClient.invalidateQueries({ queryKey: ['rfis'] });
      pushToast('success', `${formatRfiNo(rfi.rfi_no, rfi.revision)} approved`);
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Failed to approve');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold text-ink-primary">Inspection Queue</h1>
          <p className="text-[13px] text-ink-secondary">
            Prioritised by oldest submission · 48-hour SLA target
          </p>
        </div>
      </div>

      {rfisQuery.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-20 rounded-md bg-muted animate-pulse" />
          ))}
        </div>
      ) : (
        groups.map((grp) => (
          <section
            key={grp.id}
            className="bg-surface border border-line-subtle rounded-md overflow-hidden"
          >
            <div className="px-4 py-2.5 bg-elevated border-b border-line-subtle flex items-center justify-between">
              <div>
                <h2 className="text-[14px] font-semibold text-ink-primary">
                  {grp.title}{' '}
                  <span className="ml-1.5 font-mono text-[12px] text-ink-muted">
                    ({grp.items.length})
                  </span>
                </h2>
                <p className="text-[12px] text-ink-muted">{grp.subtitle}</p>
              </div>
            </div>

            {grp.items.length === 0 ? (
              <div className="px-4 py-5 text-[13px] text-ink-muted">
                No RFIs in {grp.title.toLowerCase()}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="cr-table">
                  <thead>
                    <tr>
                      <th>RFI No</th>
                      <th>Layer</th>
                      <th>Chainage</th>
                      <th>Contractor</th>
                      <th>Submitted</th>
                      <th>SLA (48 h)</th>
                      <th>Status</th>
                      <th className="!text-right">Quick Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grp.items.map((rfi) => (
                      <tr key={rfi.id}>
                        <td>
                          <Link
                            to={`/rfis/${rfi.id}`}
                            className="font-mono-num font-semibold text-ink-primary hover:text-accent-fg hover:underline"
                          >
                            {formatRfiNo(rfi.rfi_no, rfi.revision)}
                          </Link>
                          <span className="ml-1.5 text-[11px] font-mono text-ink-muted">
                            {rfi.package_code}
                          </span>
                        </td>
                        <td className="font-medium">{rfi.layer_name}</td>
                        <td className="font-mono-num text-[12px] text-ink-secondary">
                          {formatRange(rfi.start_m, rfi.end_m)}
                        </td>
                        <td className="text-ink-secondary">{rfi.contractor_name}</td>
                        <td className="font-mono-num text-[12px] text-ink-muted">
                          {formatIST(rfi.submitted_at)}
                        </td>
                        <td>
                          <SlaBadge submittedAt={rfi.submitted_at} />
                        </td>
                        <td>
                          <StatusBadge status={rfi.status} />
                        </td>
                        <td className="text-right whitespace-nowrap">
                          {rfi.status === 'SUBMITTED' && (
                            <button
                              type="button"
                              disabled={busyId === rfi.id}
                              onClick={() => void quickSchedule(rfi)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm bg-accent hover:bg-accent-hover text-accent-text text-[12px] font-semibold disabled:opacity-50"
                            >
                              <CalendarClock className="w-3.5 h-3.5" />
                              Schedule +2h
                            </button>
                          )}
                          {rfi.status === 'SCHEDULED' && (
                            <Link
                              to={`/rfis/${rfi.id}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-line-strong bg-elevated hover:bg-muted text-[12px] font-medium text-ink-primary"
                            >
                              Record Inspection
                            </Link>
                          )}
                          {rfi.status === 'INSPECTED' && (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyId === rfi.id}
                                onClick={() => void quickApprove(rfi)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm bg-[var(--status-approved-fill)] text-white text-[12px] font-semibold disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Approve
                              </button>
                              <Link
                                to={`/rfis/${rfi.id}`}
                                className="px-2.5 py-1 rounded-sm border border-line-strong bg-elevated hover:bg-muted text-[12px] font-medium text-ink-primary"
                              >
                                Decide
                              </Link>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ))
      )}
    </div>
  );
}

