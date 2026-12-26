type Json = unknown;

/** Values that can take the place of any field: wrong types, edge numbers, and text around `limits` in length. */
const replacements = (limits: number[]): Json[] => [
  null, true, false, 0, 1, 2, 3, -1, 90, -90, 90.0001, -90.0001, 180, -180, 180.0001, -180.0001, 1e308,
  '', ' ', '1', 'a', 'must', 'want', 'want-to-see', 'maybe', 'Must', 'Björk', '\u0000', '\ud800', '\udc00', '👩‍🎤',
  [], {}, [null], [[]], [{}], ['must'], [{ id: 'x' }], [{ id: 1 }], { id: 'x' }, { s1: 'must' }, { constructor: 'must' }, { constructor: 1 },
  ...limits.flatMap((n) => [
    'x'.repeat(n), 'x'.repeat(n + 1), '🎧'.repeat(n), '🎧'.repeat(n + 1), '🎧'.repeat(n - 1) + 'x', '\ud800'.repeat(n), '\ud800'.repeat(n + 1), '\udc00\ud800'.repeat(n / 2),
  ]),
];

/**
 * JSON texts that each differ from `valid` in one place: every field replaced, removed or repeated in its list, and an
 * extra key (also `__proto__`) in every object. A test runs two validators over them and expects the same answer.
 */
export function jsonVariants(valid: Json, limits: number[] = []): string[] {
  const out = [JSON.stringify(valid)];
  const visit = (node: Json, wrap: (text: string) => string) => {
    for (const value of replacements(limits)) out.push(wrap(JSON.stringify(value)));
    out.push(wrap('1e999'), wrap('-0'));
    if (Array.isArray(node)) {
      const items = node.map((item) => JSON.stringify(item));
      for (const count of [0, 2, 50, 51]) out.push(wrap(`[${Array.from({ length: count }, () => items[0]).join()}]`));
      node.forEach((item, i) => visit(item, (text) => wrap(`[${items.map((old, j) => (j === i ? text : old)).join()}]`)));
    } else if (typeof node === 'object' && node !== null) {
      const fields = Object.entries(node).map(([key, value]) => `${JSON.stringify(key)}:${JSON.stringify(value)}`);
      for (const extra of ['"extra":1', '"extra":"must"', '"__proto__":1', '"__proto__":{"id":"x"}', '"__proto__":"must"', '"constructor":"must"', '"planB":"x"']) {
        out.push(wrap(`{${[...fields, extra].join()}}`));
      }
      Object.entries(node).forEach(([key, value], i) => {
        out.push(wrap(`{${fields.filter((_, j) => j !== i).join()}}`));
        visit(value, (text) => wrap(`{${fields.map((old, j) => (j === i ? `${JSON.stringify(key)}:${text}` : old)).join()}}`));
      });
    }
  };
  visit(valid, (text) => text);
  return out;
}
