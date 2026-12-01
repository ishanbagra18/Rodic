import { Interval, intersectIntervals } from './chainage';

export interface TimedApproval extends Interval {
  approvedAt: Date;
}

export interface UncuredStretch extends Interval {
  eligibleAt: Date;
}

const MS_PER_HOUR = 60 * 60 * 1000;

/**
 * Find sub-stretches of `target` where the lower-layer approval has not yet
 * cured for `curingHours` as of `now`.
 */
export function findUncuredStretches(
  target: Interval,
  lowerApprovals: TimedApproval[],
  curingHours: number,
  now: Date,
): UncuredStretch[] {
  if (curingHours <= 0) return [];

  const uncured: UncuredStretch[] = [];
  for (const app of lowerApprovals) {
    const overlap = intersectIntervals(target, app);
    if (!overlap) continue;

    const eligibleAt = new Date(app.approvedAt.getTime() + curingHours * MS_PER_HOUR);
    if (eligibleAt.getTime() > now.getTime()) {
      uncured.push({
        startM: overlap.startM,
        endM: overlap.endM,
        eligibleAt,
      });
    }
  }

  uncured.sort((a, b) => a.startM - b.startM);
  return uncured;
}
