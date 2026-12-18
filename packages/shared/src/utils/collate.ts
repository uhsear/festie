// One Intl.Collator per sensitivity, built on first use and reused. `a.localeCompare(b, undefined, options)`
// makes the engine resolve the options on every call (about 8 us in V8 against 0.07 us for a reused
// collator), and a schedule rebuild sorts the same day's sets several times.

let baseCollator: Intl.Collator | undefined;
let defaultCollator: Intl.Collator | undefined;

/** `a.localeCompare(b, undefined, { sensitivity: 'base' })`: accents and case do not count. */
export function compareNames(a: string, b: string): number {
  baseCollator ??= new Intl.Collator(undefined, { sensitivity: 'base' });
  return baseCollator.compare(a, b);
}

/** `a.localeCompare(b)`: the default sensitivity, where case and accents break ties. */
export function compareDefault(a: string, b: string): number {
  defaultCollator ??= new Intl.Collator();
  return defaultCollator.compare(a, b);
}
