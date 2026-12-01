export interface Interval {
  startM: number;
  endM: number;
}

const CHAINAGE_REGEX = /^(\d+)\+(\d{3})$/;

/**
 * Parse a chainage string like "12+300" into integer metres (12300).
 * Throws an Error if the format is invalid.
 */
export function parseChainage(input: string): number {
  const trimmed = input.trim();
  const match = CHAINAGE_REGEX.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid chainage format "${input}". Expected format km+mmm (e.g. 12+300)`);
  }
  const km = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isSafeInteger(km) || !Number.isSafeInteger(m) || m < 0 || m > 999) {
    throw new Error(`Invalid chainage value "${input}"`);
  }
  return km * 1000 + m;
}

/**
 * Format integer metres (e.g. 12050) into "12+050".
 */
export function formatChainage(metres: number): string {
  if (!Number.isInteger(metres) || metres < 0) {
    throw new Error(`Invalid chainage metres: ${metres}`);
  }
  const km = Math.floor(metres / 1000);
  const m = metres % 1000;
  return `${km}+${String(m).padStart(3, '0')}`;
}

/**
 * Format an interval as "10+500 to 10+700".
 */
export function formatInterval(interval: Interval): string {
  return `${formatChainage(interval.startM)} to ${formatChainage(interval.endM)}`;
}

/**
 * Validate that startM < endM and both lie within package bounds [boundStartM, boundEndM].
 */
export function validateRange(
  startM: number,
  endM: number,
  boundStartM = 0,
  boundEndM = 20000,
): { valid: true } | { valid: false; message: string } {
  if (!Number.isInteger(startM) || !Number.isInteger(endM)) {
    return { valid: false, message: 'Chainage values must be integer metres' };
  }
  if (startM < 0 || endM < 0) {
    return { valid: false, message: 'Chainage values cannot be negative' };
  }
  if (startM >= endM) {
    return {
      valid: false,
      message: `Start chainage (${formatChainage(startM)}) must be less than end chainage (${formatChainage(endM)})`,
    };
  }
  if (startM < boundStartM || endM > boundEndM) {
    return {
      valid: false,
      message: `Range ${formatChainage(startM)} to ${formatChainage(endM)} must lie within package bounds ${formatChainage(boundStartM)} to ${formatChainage(boundEndM)}`,
    };
  }
  return { valid: true };
}

/**
 * Check if two half-open intervals [startM, endM) overlap.
 * Touching intervals (e.g. [10000, 10500) and [10500, 10700)) do NOT overlap.
 */
export function overlaps(a: Interval, b: Interval): boolean {
  return a.startM < b.endM && b.startM < a.endM;
}

/**
 * Intersect two half-open intervals, returning null if they do not overlap.
 */
export function intersectIntervals(a: Interval, b: Interval): Interval | null {
  const startM = Math.max(a.startM, b.startM);
  const endM = Math.min(a.endM, b.endM);
  return startM < endM ? { startM, endM } : null;
}

/**
 * Merge overlapping and touching half-open intervals, returning them sorted by startM.
 */
export function mergeIntervals(ranges: Interval[]): Interval[] {
  const valid = ranges.filter((r) => r.startM < r.endM);
  if (valid.length === 0) return [];

  const sorted = [...valid].sort((a, b) => a.startM - b.startM || a.endM - b.endM);
  const merged: Interval[] = [{ startM: sorted[0].startM, endM: sorted[0].endM }];

  for (let i = 1; i < sorted.length; i++) {
    const current = sorted[i];
    const last = merged[merged.length - 1];
    if (current.startM <= last.endM) {
      last.endM = Math.max(last.endM, current.endM);
    } else {
      merged.push({ startM: current.startM, endM: current.endM });
    }
  }

  return merged;
}

/**
 * Subtract covered intervals from a single target interval, returning sorted uncovered pieces.
 */
export function subtractIntervals(target: Interval, covered: Interval[]): Interval[] {
  if (target.startM >= target.endM) return [];

  const mergedCovered = mergeIntervals(covered);
  const result: Interval[] = [];
  let cursor = target.startM;

  for (const cov of mergedCovered) {
    if (cov.endM <= cursor) continue;
    if (cov.startM >= target.endM) break;

    if (cov.startM > cursor) {
      result.push({ startM: cursor, endM: Math.min(cov.startM, target.endM) });
    }
    cursor = Math.max(cursor, cov.endM);
    if (cursor >= target.endM) break;
  }

  if (cursor < target.endM) {
    result.push({ startM: cursor, endM: target.endM });
  }

  return result;
}

/**
 * Subtract covered intervals from a list of target intervals, returning merged uncovered pieces.
 */
export function subtractIntervalLists(targets: Interval[], covered: Interval[]): Interval[] {
  const pieces: Interval[] = [];
  for (const t of mergeIntervals(targets)) {
    pieces.push(...subtractIntervals(t, covered));
  }
  return mergeIntervals(pieces);
}

/**
 * Return total length (in metres) of the union of intervals, counting overlaps once.
 */
export function totalLength(ranges: Interval[]): number {
  return mergeIntervals(ranges).reduce((sum, r) => sum + (r.endM - r.startM), 0);
}
