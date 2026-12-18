import type { ListRow } from '../components/schedule/listRow';

// A schedule screen rebuilds its arrays and maps on every clock tick and every pick, and most rebuilds
// land on the same content. Handing the list the previous object for equal content lets React skip the
// work below it. Each `reuse*` returns `prev` itself when nothing differs, so identity means "no change".

/** Same length and the same element at every index. */
export function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, i) => item === b[i]);
}

export function reuseItems<T>(prev: T[], next: T[]): T[] {
  return sameItems(prev, next) ? prev : next;
}

function sameFields(a: object, b: object): boolean {
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) => Object.is(left[key], right[key]));
}

/** A Map whose values are flat objects (the clash badges): same keys, and each value has the same fields. */
export function reuseFlatMap<V extends object>(prev: Map<string, V>, next: Map<string, V>): Map<string, V> {
  if (prev.size !== next.size) return next;
  for (const [key, value] of next) {
    const before = prev.get(key);
    if (!before || !sameFields(before, value)) return next;
  }
  return prev;
}

function sameRow(a: ListRow, b: ListRow): boolean {
  if (a.kind !== b.kind || a.key !== b.key) return false;
  if (a.kind === 'set' && b.kind === 'set') return a.set === b.set;
  if (a.kind === 'entry' && b.kind === 'entry') return a.entry === b.entry && sameFields(a.set, b.set);
  return sameFields(a, b);
}

/**
 * The new rows, with each unchanged row replaced by its previous object, so the list's cells for those rows
 * see the same `item`. When every row is unchanged the previous array comes back.
 */
export function reuseRows(prev: ListRow[], next: ListRow[]): ListRow[] {
  const before = new Map(prev.map((row) => [row.key, row]));
  const merged = next.map((row) => {
    const old = before.get(row.key);
    return old && sameRow(old, row) ? old : row;
  });
  return sameItems(prev, merged) ? prev : merged;
}
