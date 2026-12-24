import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Every sheet becomes a centred card or a side panel at lg (ui/Sheet, DetailPanel). The ::after strip that hides the
// gap under a sheet pulled past its top then hangs below it as a blank tail (desktop report, 2026-10-29).
// vitest runs from packages/web; jsdom gives import.meta.url a non-file scheme.
const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const themeCss = read('src/styles/theme.css');
const sheets = ['src/components/ui/Sheet.tsx', 'src/components/features/DetailPanel.tsx'].map(read);

describe('sheet strip', () => {
  it('theme.css hides the strip for every sheet at lg', () => {
    expect(themeCss).toMatch(/@media \(width >= 64rem\) \{\s*\[data-sheet\]::after \{\s*display: none;/);
  });

  it('draws the strip below the sheet in its own colour, and no later rule shows it again', () => {
    const rules = [...themeCss.matchAll(/\[data-sheet\]::after \{([^}]*)\}/g)].map((rule) => rule[1]!);
    expect(rules).toHaveLength(2);
    expect(rules[0]).toMatch(/content: '';/);
    expect(rules[0]).toMatch(/top: 100%;/);
    expect(rules[0]).toMatch(/background: inherit;/);
    expect(rules[1]).toMatch(/^\s*display: none;\s*$/);
  });

  it.each(sheets.map((source) => [source.match(/data-sheet="(\w+)"/)?.[1], source]))(
    'the %s sheet scrolls in its body, not in the panel, or the strip becomes a blank tail to scroll to',
    (kind, source) => {
      expect(kind).toBeDefined();
      const panel = source!.slice(source!.indexOf('<RadixDialog.Content'), source!.indexOf('</RadixDialog.Content>'));
      expect(panel.split('data-sheet-body')[0]).not.toContain('overflow-');
      expect(source).toMatch(/data-sheet-body\s+className=[^>]*overflow-y-auto/);
    },
  );
});
