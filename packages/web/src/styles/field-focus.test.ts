import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (name: string) => readFileSync(resolve(process.cwd(), 'src/styles', name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const components = read('components.css');

describe('a field in use', () => {
  it('has the 2px line on :focus for dates and times, because Safari gives them no :focus-visible', () => {
    // :where keeps the rule weaker than the aria-invalid and disabled classes of the field.
    const rule = /input:where\(([^)]*)\):focus\s*\{([^}]*)\}/.exec(components);
    expect(rule?.[1]!.match(/'[a-z-]+'/g)).toEqual(["'date'", "'time'", "'datetime-local'"]);
    expect(rule?.[2]).toMatch(/outline: 2px solid var\(--color-accent-aqua\);\s*outline-offset: -1px;/);
  });

  it('has no glow beside the line', () => {
    const rules = [...(components + read('base.css')).matchAll(/([^{}]*\b(?:input|select|textarea)[^{}]*:focus[^{}]*)\{([^}]*)\}/g)];
    expect(rules.length).toBeGreaterThan(1);
    for (const [, , body] of rules) expect(body).not.toContain('box-shadow');
  });
});
