// One Intl.Collator, built on first use and reused. `a.localeCompare(b, undefined, options)`
// makes the engine resolve the options on every call (about 8 us in V8 against 0.07 us for a reused
// collator), and a schedule rebuild sorts the same day's sets several times.

let baseCollator: Intl.Collator | undefined;

/** `a.localeCompare(b, undefined, { sensitivity: 'base' })`: accents and case do not count. */
export function compareNames(a: string, b: string): number {
  return (baseCollator ??= new Intl.Collator(undefined, { sensitivity: 'base' })).compare(a, b);
}
