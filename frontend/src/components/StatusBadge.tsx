export type RfiStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'SCHEDULED'
  | 'INSPECTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'PARTLY_APPROVED';

const STYLES: Record<string, string> = {
  APPROVED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  PARTLY_APPROVED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  SUBMITTED: 'bg-amber-100 text-amber-800 border-amber-200',
  SCHEDULED: 'bg-amber-100 text-amber-800 border-amber-200',
  INSPECTED: 'bg-amber-100 text-amber-800 border-amber-200',
  UNDER_INSPECTION: 'bg-amber-100 text-amber-800 border-amber-200',
  REJECTED: 'bg-rose-100 text-rose-800 border-rose-200',
  DRAFT: 'bg-slate-100 text-slate-700 border-slate-200',
  NOT_STARTED: 'bg-slate-100 text-slate-600 border-slate-200',
};

export function StatusBadge({ status }: { status: string }) {
  const cls = STYLES[status] ?? STYLES.DRAFT;
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${cls}`}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
}
