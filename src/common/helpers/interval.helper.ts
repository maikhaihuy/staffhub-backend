/**
 * Half-open time intervals `[start, end)` in epoch milliseconds.
 *
 * Used by the week validator to check presence "minute by minute" exactly:
 * between two consecutive interval boundaries every count is constant, so a
 * sweep over boundaries gives the same answer as a per-minute array without
 * depending on the minute grid or the process timezone.
 */
export interface Interval {
  start: number;
  end: number;
}

export interface CountSegment extends Interval {
  count: number;
}

/** Sorted, non-overlapping, non-touching union; empty intervals dropped. */
export function unionIntervals(intervals: Interval[]): Interval[] {
  const sorted = intervals
    .filter((i) => i.end > i.start)
    .map((i) => ({ start: i.start, end: i.end }))
    .sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const current of sorted) {
    const last = out[out.length - 1];
    if (last && current.start <= last.end) {
      last.end = Math.max(last.end, current.end);
    } else {
      out.push(current);
    }
  }
  return out;
}

/** Parts of `a` covered by `b`. */
export function intersectIntervals(a: Interval[], b: Interval[]): Interval[] {
  const left = unionIntervals(a);
  const right = unionIntervals(b);
  const out: Interval[] = [];
  for (const x of left) {
    for (const y of right) {
      const start = Math.max(x.start, y.start);
      const end = Math.min(x.end, y.end);
      if (end > start) out.push({ start, end });
    }
  }
  return unionIntervals(out);
}

/** Parts of `a` not covered by `b`. */
export function subtractIntervals(a: Interval[], b: Interval[]): Interval[] {
  const cut = unionIntervals(b);
  const out: Interval[] = [];
  for (const x of unionIntervals(a)) {
    let pieces: Interval[] = [x];
    for (const y of cut) {
      pieces = pieces.flatMap((p) => {
        if (y.end <= p.start || y.start >= p.end) return [p];
        const rest: Interval[] = [];
        if (y.start > p.start) rest.push({ start: p.start, end: y.start });
        if (y.end < p.end) rest.push({ start: y.end, end: p.end });
        return rest;
      });
    }
    out.push(...pieces);
  }
  return unionIntervals(out);
}

/**
 * Over `window`, how many `members` are present at each moment. Each member
 * is one person's presence (any intervals; overlaps count the person once).
 * Returns maximal segments of constant count, in time order; parts outside
 * `window` are not returned.
 */
export function countSegments(
  window: Interval[],
  members: Interval[][],
): CountSegment[] {
  const area = unionIntervals(window);
  const people = members.map(unionIntervals);
  const bounds = new Set<number>();
  for (const i of area) bounds.add(i.start).add(i.end);
  for (const person of people) {
    for (const i of person) bounds.add(i.start).add(i.end);
  }
  const points = [...bounds].sort((a, b) => a - b);

  const out: CountSegment[] = [];
  for (let k = 0; k < points.length - 1; k++) {
    const start = points[k];
    const end = points[k + 1];
    if (!area.some((i) => i.start <= start && end <= i.end)) continue;
    const count = people.filter((person) =>
      person.some((i) => i.start <= start && end <= i.end),
    ).length;
    const last = out[out.length - 1];
    if (last && last.end === start && last.count === count) {
      last.end = end;
    } else {
      out.push({ start, end, count });
    }
  }
  return out;
}
