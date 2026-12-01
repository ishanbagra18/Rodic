import { describe, expect, it } from 'vitest';
import { buildPlanVsActualSeries, computeDaysBehind } from '../../src/domain/planMath';
import { buildStripSegments } from '../../src/domain/strip';

describe('strip segments', () => {
  it('merges and prioritizes APPROVED > UNDER_INSPECTION > REJECTED > NOT_STARTED', () => {
    const segments = buildStripSegments(
      0,
      20000,
      [{ startM: 10000, endM: 10500 }],
      [{ startM: 10300, endM: 11000 }],
      [{ startM: 10800, endM: 11500 }],
    );

    expect(segments).toEqual([
      { startM: 0, endM: 10000, status: 'NOT_STARTED' },
      { startM: 10000, endM: 10500, status: 'APPROVED' },
      { startM: 10500, endM: 11000, status: 'UNDER_INSPECTION' },
      { startM: 11000, endM: 11500, status: 'REJECTED' },
      { startM: 11500, endM: 20000, status: 'NOT_STARTED' },
    ]);
  });
});

describe('planMath & daysBehind', () => {
  const plans = [
    { month: '2026-01-01', plannedKm: 3.1 }, // Jan has 31 days -> 0.1 km/day
    { month: '2026-02-01', plannedKm: 2.8 }, // Feb 2026 has 28 days -> 0.1 km/day
  ];

  it('returns 0 days behind when actual >= planned', () => {
    const today = new Date('2026-01-16T00:00:00.000Z'); // planned = 1.5 km
    expect(computeDaysBehind(plans, 1.5, today)).toBe(0);
    expect(computeDaysBehind(plans, 2.0, today)).toBe(0);
  });

  it('computes exact days behind using linear interpolation', () => {
    const today = new Date('2026-01-21T00:00:00.000Z'); // planned = 2.0 km
    // actual = 1.0 km -> reached on 2026-01-11 -> 10 days behind
    expect(computeDaysBehind(plans, 1.0, today)).toBe(10);
  });

  it('builds cumulative series counting overlaps once', () => {
    const today = new Date('2026-01-20T00:00:00.000Z');
    const result = buildPlanVsActualSeries(
      plans,
      [
        { startM: 0, endM: 1000, approvedAt: new Date('2026-01-05T10:00:00Z') },
        { startM: 500, endM: 1500, approvedAt: new Date('2026-01-10T10:00:00Z') },
      ],
      today,
    );
    expect(result.actualTodayKm).toBe(1.5);
    expect(result.daysBehind).toBe(4);
    expect(result.series.length).toBe(3);
  });
});
