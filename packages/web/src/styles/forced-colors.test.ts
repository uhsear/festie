import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8');
const PRESSED = "[aria-pressed='true']:not(.day-tab-underline)";
const RADIO = "[role='radio'][aria-checked='true']";

describe('forced colours', () => {
  // The browser drops the tint of a chosen part, so without these rules a chosen radio looks like the rest.
  it.each(['', ' *', ' *:empty'])('a chosen radio gets the system selection colours like a pressed button: "%s"', (child) => {
    const rule = css.split('}').find((block) => block.includes(`${PRESSED}${child},`));
    expect(rule).toContain(`${RADIO}${child},`);
  });
});
