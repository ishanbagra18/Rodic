import { describe, expect, it } from 'vitest';
import {
  formatChainage,
  formatInterval,
  intersectIntervals,
  mergeIntervals,
  overlaps,
  parseChainage,
  subtractIntervals,
  totalLength,
  validateRange,
} from '../../src/domain/chainage';

describe('chainage domain helpers', () => {
  describe('parseChainage & formatChainage', () => {
    it('round-trips valid chainage strings', () => {
      expect(parseChainage('0+000')).toBe(0);
      expect(parseChainage('12+300')).toBe(12300);
      expect(parseChainage('12+050')).toBe(12050);
      expect(parseChainage('20+000')).toBe(20000);

      expect(formatChainage(0)).toBe('0+000');
      expect(formatChainage(12300)).toBe('12+300');
      expect(formatChainage(12050)).toBe('12+050');
      expect(formatChainage(5)).toBe('0+005');
    });

    it('rejects invalid chainage formats', () => {
      expect(() => parseChainage('')).toThrow();
      expect(() => parseChainage('12.300')).toThrow();
      expect(() => parseChainage('12+30')).toThrow();
      expect(() => parseChainage('12+1000')).toThrow();
      expect(() => parseChainage('-1+000')).toThrow();
      expect(() => parseChainage('abc')).toThrow();
    });

    it('formats intervals cleanly', () => {
      expect(formatInterval({ startM: 10500, endM: 10700 })).toBe('10+500 to 10+700');
    });
  });

  describe('validateRange', () => {
    it('validates bounds and start < end', () => {
      expect(validateRange(10000, 10500, 0, 20000)).toEqual({ valid: true });
      expect(validateRange(10500, 10500, 0, 20000).valid).toBe(false);
      expect(validateRange(10500, 10000, 0, 20000).valid).toBe(false);
      expect(validateRange(-100, 500, 0, 20000).valid).toBe(false);
      expect(validateRange(19000, 20500, 0, 20000).valid).toBe(false);
    });
  });

  describe('overlaps & intersectIntervals', () => {
    it('treats touching intervals as non-overlapping', () => {
      expect(overlaps({ startM: 10000, endM: 10500 }, { startM: 10500, endM: 10700 })).toBe(false);
      expect(overlaps({ startM: 10000, endM: 10500 }, { startM: 10499, endM: 10700 })).toBe(true);
    });

    it('computes intersections', () => {
      expect(
        intersectIntervals({ startM: 10000, endM: 10500 }, { startM: 10300, endM: 10800 }),
      ).toEqual({ startM: 10300, endM: 10500 });
      expect(
        intersectIntervals({ startM: 10000, endM: 10500 }, { startM: 10500, endM: 10800 }),
      ).toBeNull();
    });
  });

  describe('mergeIntervals', () => {
    it('merges overlapping, touching, and unsorted intervals while preserving gaps', () => {
      const merged = mergeIntervals([
        { startM: 10700, endM: 11000 },
        { startM: 10000, endM: 10300 },
        { startM: 10300, endM: 10500 },
        { startM: 10200, endM: 10400 },
      ]);
      expect(merged).toEqual([
        { startM: 10000, endM: 10500 },
        { startM: 10700, endM: 11000 },
      ]);
    });

    it('handles empty input', () => {
      expect(mergeIntervals([])).toEqual([]);
    });
  });

  describe('subtractIntervals', () => {
    it('returns empty when fully covered', () => {
      expect(
        subtractIntervals({ startM: 10000, endM: 10500 }, [{ startM: 9000, endM: 11000 }]),
      ).toEqual([]);
    });

    it('returns gap in the middle (panel scenario)', () => {
      expect(
        subtractIntervals({ startM: 10000, endM: 11000 }, [
          { startM: 10000, endM: 10500 },
          { startM: 10700, endM: 11000 },
        ]),
      ).toEqual([{ startM: 10500, endM: 10700 }]);
    });

    it('returns gaps at the edges', () => {
      expect(
        subtractIntervals({ startM: 10000, endM: 11000 }, [{ startM: 10200, endM: 10800 }]),
      ).toEqual([
        { startM: 10000, endM: 10200 },
        { startM: 10800, endM: 11000 },
      ]);
    });

    it('returns multiple gaps', () => {
      expect(
        subtractIntervals({ startM: 10000, endM: 11000 }, [
          { startM: 10100, endM: 10300 },
          { startM: 10500, endM: 10700 },
        ]),
      ).toEqual([
        { startM: 10000, endM: 10100 },
        { startM: 10300, endM: 10500 },
        { startM: 10700, endM: 11000 },
      ]);
    });

    it('returns target unchanged when there is no cover', () => {
      expect(subtractIntervals({ startM: 10000, endM: 10500 }, [])).toEqual([
        { startM: 10000, endM: 10500 },
      ]);
    });
  });

  describe('totalLength', () => {
    it('counts overlaps once', () => {
      expect(
        totalLength([
          { startM: 10000, endM: 10500 },
          { startM: 10300, endM: 10800 },
          { startM: 11000, endM: 11200 },
        ]),
      ).toBe(1000);
    });
  });
});
