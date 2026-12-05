import {
  countSegments,
  intersectIntervals,
  subtractIntervals,
  unionIntervals,
} from './interval.helper';

const i = (start: number, end: number) => ({ start, end });

describe('interval.helper', () => {
  describe('unionIntervals', () => {
    it('merges overlapping and touching intervals, drops empty ones', () => {
      expect(
        unionIntervals([i(5, 8), i(0, 2), i(2, 3), i(7, 10), i(4, 4)]),
      ).toEqual([i(0, 3), i(5, 10)]);
    });

    it('returns [] for no intervals', () => {
      expect(unionIntervals([])).toEqual([]);
    });
  });

  describe('intersectIntervals', () => {
    it('keeps only the common parts', () => {
      expect(intersectIntervals([i(0, 10), i(20, 30)], [i(5, 25)])).toEqual([
        i(5, 10),
        i(20, 25),
      ]);
    });

    it('touching intervals do not intersect', () => {
      expect(intersectIntervals([i(0, 5)], [i(5, 9)])).toEqual([]);
    });
  });

  describe('subtractIntervals', () => {
    it('cuts holes and edges', () => {
      expect(
        subtractIntervals([i(0, 10)], [i(2, 3), i(8, 12), i(-5, 1)]),
      ).toEqual([i(1, 2), i(3, 8)]);
    });

    it('fully covered → empty', () => {
      expect(subtractIntervals([i(2, 4)], [i(0, 5)])).toEqual([]);
    });

    it('nothing to cut → unchanged', () => {
      expect(subtractIntervals([i(2, 4)], [])).toEqual([i(2, 4)]);
    });
  });

  describe('countSegments', () => {
    it('returns maximal constant-count segments inside the window', () => {
      // window 0–10; A whole, B from 4, C 6–8
      expect(
        countSegments([i(0, 10)], [[i(0, 10)], [i(4, 10)], [i(6, 8)]]),
      ).toEqual([
        { start: 0, end: 4, count: 1 },
        { start: 4, end: 6, count: 2 },
        { start: 6, end: 8, count: 3 },
        { start: 8, end: 10, count: 2 },
      ]);
    });

    it('counts a person with overlapping intervals once', () => {
      expect(countSegments([i(0, 10)], [[i(0, 6), i(4, 10)]])).toEqual([
        { start: 0, end: 10, count: 1 },
      ]);
    });

    it('merges equal counts across a person boundary', () => {
      // A 0–5 then B 5–10: count stays 1
      expect(countSegments([i(0, 10)], [[i(0, 5)], [i(5, 10)]])).toEqual([
        { start: 0, end: 10, count: 1 },
      ]);
    });

    it('ignores presence outside the window and gaps in the window', () => {
      expect(countSegments([i(0, 2), i(6, 8)], [[i(-5, 20)]])).toEqual([
        { start: 0, end: 2, count: 1 },
        { start: 6, end: 8, count: 1 },
      ]);
    });

    it('nobody → one zero segment per window piece', () => {
      expect(countSegments([i(0, 4)], [])).toEqual([
        { start: 0, end: 4, count: 0 },
      ]);
    });
  });
});
