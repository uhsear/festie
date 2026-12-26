// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/** The order of festival days, and which day is which after a save. Days have no id: rows point to a day by its position. */

type Dated = { date?: string | null };
type DayLike = Dated & { label?: string | null; sets?: { id: string }[] };

const isDated = (day: Dated) => /^\d{4}-\d{2}-\d{2}/.test(day.date ?? '');

/** The days with the dated ones in date order. A day without a date keeps its place. Returns the same array when nothing moves. */
export function inDateOrder<T extends Dated>(days: T[]): T[] {
  const dated = days.filter(isDated);
  if (dated.every((day, i) => i === 0 || dated[i - 1]!.date! <= day.date!)) return days;
  dated.sort((a, b) => (a.date! < b.date! ? -1 : a.date! > b.date! ? 1 : 0));
  return days.map((day) => (isDated(day) ? dated.shift()! : day));
}

/**
 * The new position of each old day that is still there. A day is the same when its date and name are the same, else when
 * it holds the same sets, else by date or name alone. An old day without a date or a name goes by its position.
 */
export function dayPositions(before: DayLike[], after: DayLike[]): Map<number, number> {
  const positions = new Map<number, number>();
  const taken = new Set<number>();
  const pairWhere = (same: (a: DayLike, b: DayLike, i: number, j: number) => boolean) =>
    before.forEach((a, i) => {
      const j = positions.has(i) ? -1 : after.findIndex((b, k) => !taken.has(k) && same(a, b, i, k));
      if (j < 0) return;
      positions.set(i, j);
      taken.add(j);
    });
  const sameDate = (a: Dated, b: Dated) => !!a.date && a.date === b.date;
  const sameLabel = (a: DayLike, b: DayLike) => !!a.label && a.label === b.label;
  const shared = (a: DayLike, b: DayLike) => {
    const ids = new Set(a.sets?.map((s) => s.id));
    return (b.sets ?? []).filter((s) => ids.has(s.id)).length;
  };

  pairWhere((a, b) => sameDate(a, b) && sameLabel(a, b));
  const bySets = before
    .flatMap((a, i) => after.map((b, j) => ({ i, j, sets: shared(a, b), dated: sameDate(a, b) })))
    .filter((p) => p.sets > 0)
    .sort((p, q) => q.sets - p.sets || Number(q.dated) - Number(p.dated));
  for (const { i, j } of bySets) pairWhere((_a, _b, x, y) => x === i && y === j);
  // When a date went and another came, the dates were corrected, so the name says more than the date.
  const isMoved = (from: DayLike[], to: DayLike[]) => from.some((a) => !!a.date && !to.some((b) => sameDate(a, b)));
  const corrected = isMoved(before, after) && isMoved(after, before);
  for (const same of corrected ? [sameLabel, sameDate] : [sameDate, sameLabel]) pairWhere(same);
  pairWhere((a, _b, i, j) => !a.date && !a.label && i === j);
  return positions;
}
