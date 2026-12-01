import { Interval, totalLength } from './chainage';

export interface MonthlyPlanPoint {
  month: string; // YYYY-MM-DD (1st of month)
  plannedKm: number;
}

export interface ApprovalEvent {
  startM: number;
  endM: number;
  approvedAt: Date;
}

export interface PlanVsActualPoint {
  date: string; // YYYY-MM-DD
  plannedCumulativeKm: number;
  actualCumulativeKm: number | null;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function monthEndUtc(monthStartStr: string): Date {
  const d = new Date(`${monthStartStr}T00:00:00.000Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
}

/**
 * Compute cumulative planned km at a given timestamp using linear interpolation within each month.
 */
export function plannedCumulativeAt(plans: MonthlyPlanPoint[], at: Date): number {
  if (plans.length === 0) return 0;
  const sorted = [...plans].sort((a, b) => a.month.localeCompare(b.month));
  let cum = 0;

  for (const p of sorted) {
    const start = new Date(`${p.month}T00:00:00.000Z`);
    const end = monthEndUtc(p.month);
    if (at <= start) {
      break;
    }
    if (at >= end) {
      cum += p.plannedKm;
    } else {
      const fraction = (at.getTime() - start.getTime()) / (end.getTime() - start.getTime());
      cum += p.plannedKm * fraction;
      break;
    }
  }

  return Number(cum.toFixed(3));
}

/**
 * Compute days behind:
 * If actualToday >= plannedToday -> 0.
 * Otherwise find earliest date D on which linearly interpolated planned cumulative reached actualToday.
 * daysBehind = floor((today - D) / 1 day).
 */
export function computeDaysBehind(
  plans: MonthlyPlanPoint[],
  actualTodayKm: number,
  today: Date,
): number {
  if (plans.length === 0) return 0;
  const sorted = [...plans].sort((a, b) => a.month.localeCompare(b.month));
  const plannedToday = plannedCumulativeAt(sorted, today);
  if (actualTodayKm >= plannedToday) return 0;

  let cum = 0;
  for (const p of sorted) {
    const start = new Date(`${p.month}T00:00:00.000Z`);
    const end = monthEndUtc(p.month);
    const nextCum = cum + p.plannedKm;
    if (actualTodayKm <= nextCum && p.plannedKm > 0) {
      const fraction = Math.max(0, (actualTodayKm - cum) / p.plannedKm);
      const reachedAtMs = start.getTime() + fraction * (end.getTime() - start.getTime());
      return Math.max(0, Math.floor((today.getTime() - reachedAtMs) / MS_PER_DAY));
    }
    cum = nextCum;
  }

  return 0;
}

export function buildPlanVsActualSeries(
  plans: MonthlyPlanPoint[],
  approvals: ApprovalEvent[],
  today: Date,
): {
  series: PlanVsActualPoint[];
  plannedTodayKm: number;
  actualTodayKm: number;
  daysBehind: number;
} {
  const sortedPlans = [...plans].sort((a, b) => a.month.localeCompare(b.month));
  const sortedApprovals = [...approvals]
    .filter((a) => a.approvedAt.getTime() <= today.getTime())
    .sort((a, b) => a.approvedAt.getTime() - b.approvedAt.getTime());

  const actualTodayKm = Number(
    (
      totalLength(sortedApprovals.map((a) => ({ startM: a.startM, endM: a.endM }))) / 1000
    ).toFixed(3),
  );
  const plannedTodayKm = plannedCumulativeAt(sortedPlans, today);
  const daysBehind = computeDaysBehind(sortedPlans, actualTodayKm, today);

  // Build points at each month end + today
  const dateSet = new Set<string>();
  for (const p of sortedPlans) {
    const end = monthEndUtc(p.month);
    const lastDayOfMonth = new Date(end.getTime() - MS_PER_DAY);
    dateSet.add(lastDayOfMonth.toISOString().slice(0, 10));
  }
  const todayStr = today.toISOString().slice(0, 10);
  dateSet.add(todayStr);

  const dates = Array.from(dateSet).sort();
  const series: PlanVsActualPoint[] = dates.map((dateStr) => {
    const endOfDay = new Date(`${dateStr}T23:59:59.999Z`);
    const plannedCumulativeKm = plannedCumulativeAt(sortedPlans, endOfDay);

    let actualCumulativeKm: number | null = null;
    if (dateStr <= todayStr) {
      const intervals: Interval[] = sortedApprovals
        .filter((a) => a.approvedAt.getTime() <= endOfDay.getTime())
        .map((a) => ({ startM: a.startM, endM: a.endM }));
      actualCumulativeKm = Number((totalLength(intervals) / 1000).toFixed(3));
    }

    return { date: dateStr, plannedCumulativeKm, actualCumulativeKm };
  });

  return {
    series,
    plannedTodayKm,
    actualTodayKm,
    daysBehind,
  };
}
