import {
  CheckCircle2,
  CircleDashed,
  Clock,
  Hourglass,
  Split,
  XCircle,
} from 'lucide-react';

export type RfiStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'SCHEDULED'
  | 'INSPECTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'PARTLY_APPROVED';

interface StatusMeta {
  bg: string;
  fg: string;
  border: string;
  pattern?: string;
  icon: React.ReactNode;
}

const STATUS_META: Record<string, StatusMeta> = {
  APPROVED: {
    bg: 'var(--status-approved-bg)',
    fg: 'var(--status-approved-fg)',
    border: 'var(--status-approved-border)',
    icon: <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />,
  },
  PARTLY_APPROVED: {
    bg: 'var(--status-approved-bg)',
    fg: 'var(--status-approved-fg)',
    border: 'var(--status-approved-border)',
    icon: <Split className="w-3 h-3 shrink-0" aria-hidden="true" />,
  },
  SUBMITTED: {
    bg: 'var(--status-inspection-bg)',
    fg: 'var(--status-inspection-fg)',
    border: 'var(--status-inspection-border)',
    pattern: 'pattern-diagonal',
    icon: <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />,
  },
  SCHEDULED: {
    bg: 'var(--status-inspection-bg)',
    fg: 'var(--status-inspection-fg)',
    border: 'var(--status-inspection-border)',
    pattern: 'pattern-diagonal',
    icon: <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />,
  },
  INSPECTED: {
    bg: 'var(--status-inspection-bg)',
    fg: 'var(--status-inspection-fg)',
    border: 'var(--status-inspection-border)',
    pattern: 'pattern-diagonal',
    icon: <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />,
  },
  UNDER_INSPECTION: {
    bg: 'var(--status-inspection-bg)',
    fg: 'var(--status-inspection-fg)',
    border: 'var(--status-inspection-border)',
    pattern: 'pattern-diagonal',
    icon: <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />,
  },
  CURING: {
    bg: 'var(--status-curing-bg)',
    fg: 'var(--status-curing-fg)',
    border: 'var(--status-curing-border)',
    pattern: 'pattern-dots',
    icon: <Hourglass className="w-3 h-3 shrink-0" aria-hidden="true" />,
  },
  REJECTED: {
    bg: 'var(--status-rejected-bg)',
    fg: 'var(--status-rejected-fg)',
    border: 'var(--status-rejected-border)',
    icon: <XCircle className="w-3 h-3 shrink-0" aria-hidden="true" />,
  },
  DRAFT: {
    bg: 'var(--status-notstarted-bg)',
    fg: 'var(--status-notstarted-fg)',
    border: 'var(--status-notstarted-border)',
    icon: <CircleDashed className="w-3 h-3 shrink-0" aria-hidden="true" />,
  },
  NOT_STARTED: {
    bg: 'var(--status-notstarted-bg)',
    fg: 'var(--status-notstarted-fg)',
    border: 'var(--status-notstarted-border)',
    icon: <CircleDashed className="w-3 h-3 shrink-0" aria-hidden="true" />,
  },
};

export function StatusBadge({ status }: { status: string }) {
  const meta = STATUS_META[status] ?? STATUS_META.DRAFT;
  const label = status === 'REJECTED' ? 'RETURNED' : status.replace(/_/g, ' ');
  return (
    <span
      style={{
        backgroundColor: meta.bg,
        color: meta.fg,
        borderColor: meta.border,
      }}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-sm text-[11px] font-semibold uppercase tracking-wide border whitespace-nowrap ${
        meta.pattern ?? ''
      }`}
    >
      {meta.icon}
      <span>{label}</span>
    </span>
  );
}
