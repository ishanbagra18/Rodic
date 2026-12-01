import { Interval, mergeIntervals, subtractIntervalLists } from './chainage';

export type StripStatus = 'APPROVED' | 'UNDER_INSPECTION' | 'REJECTED' | 'NOT_STARTED';

export interface StripSegment {
  startM: number;
  endM: number;
  status: StripStatus;
}

/**
 * Build contiguous, non-overlapping strip segments covering [boundStartM, boundEndM)
 * with precedence: APPROVED > UNDER_INSPECTION > REJECTED > NOT_STARTED.
 */
export function buildStripSegments(
  boundStartM: number,
  boundEndM: number,
  approved: Interval[],
  underInspection: Interval[],
  rejected: Interval[],
): StripSegment[] {
  const fullRange: Interval[] = [{ startM: boundStartM, endM: boundEndM }];

  const mergedApproved = mergeIntervals(approved);
  const afterApproved = subtractIntervalLists(fullRange, mergedApproved);

  const mergedInspection = mergeIntervals(underInspection);
  // Clip inspection to stretches not already approved
  const effectiveInspection = subtractIntervalLists(
    mergedInspection,
    mergedApproved,
  );
  const afterInspection = subtractIntervalLists(afterApproved, effectiveInspection);

  const mergedRejected = mergeIntervals(rejected);
  const effectiveRejected = subtractIntervalLists(
    mergedRejected,
    mergeIntervals([...mergedApproved, ...effectiveInspection]),
  );
  const notStarted = subtractIntervalLists(afterInspection, effectiveRejected);

  const all: StripSegment[] = [
    ...mergedApproved.map((r) => ({ ...r, status: 'APPROVED' as const })),
    ...effectiveInspection.map((r) => ({ ...r, status: 'UNDER_INSPECTION' as const })),
    ...effectiveRejected.map((r) => ({ ...r, status: 'REJECTED' as const })),
    ...notStarted.map((r) => ({ ...r, status: 'NOT_STARTED' as const })),
  ];

  return all
    .filter((s) => s.startM < s.endM && s.endM > boundStartM && s.startM < boundEndM)
    .map((s) => ({
      startM: Math.max(s.startM, boundStartM),
      endM: Math.min(s.endM, boundEndM),
      status: s.status,
    }))
    .sort((a, b) => a.startM - b.startM);
}
