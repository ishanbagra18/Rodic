import { describe, expect, it } from 'vitest';
import { findUncuredStretches } from '../../src/domain/curing';

describe('curing domain helper (Variant A)', () => {
  it('returns empty when curingHours is 0', () => {
    const now = new Date('2026-12-01T10:00:00Z');
    const res = findUncuredStretches(
      { startM: 10000, endM: 10500 },
      [{ startM: 10000, endM: 10500, approvedAt: now }],
      0,
      now,
    );
    expect(res).toEqual([]);
  });

  it('returns uncured stretches with eligibleAt when curing has not elapsed', () => {
    const approvedAt = new Date('2026-12-01T08:30:00Z'); // 14:00 IST
    const now = new Date('2026-12-01T10:00:00Z');
    const res = findUncuredStretches(
      { startM: 10000, endM: 10500 },
      [{ startM: 10000, endM: 10300, approvedAt }],
      24,
      now,
    );
    expect(res).toHaveLength(1);
    expect(res[0].startM).toBe(10000);
    expect(res[0].endM).toBe(10300);
    expect(res[0].eligibleAt.toISOString()).toBe('2026-12-02T08:30:00.000Z');
  });

  it('returns empty once curing time has elapsed', () => {
    const approvedAt = new Date('2026-12-01T08:30:00Z');
    const now = new Date('2026-12-02T08:30:00Z');
    const res = findUncuredStretches(
      { startM: 10000, endM: 10500 },
      [{ startM: 10000, endM: 10500, approvedAt }],
      24,
      now,
    );
    expect(res).toEqual([]);
  });
});
