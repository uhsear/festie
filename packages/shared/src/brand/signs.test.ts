import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SIGNS, SIGN_STROKE } from './signs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const read = (file: string) => readFileSync(resolve(root, 'packages', file), 'utf8');

/** Old Lucide names that the web still imports. */
const RENAMED: Record<string, string> = { 'alert-triangle': 'triangle-alert', home: 'house' };

const signOf = (lucide: string) => {
  const name = lucide.replace(/([a-z])([A-Z\d])/g, '$1-$2').toLowerCase();
  return RENAMED[name] ?? name;
};

/** The [key, value] pairs of one table in a source file, by the pattern of its rows. */
const rows = (file: string, table: string, row: RegExp) =>
  [...read(file).split(`const ${table}`)[1]!.split('};')[0]!.matchAll(row)].map(([, key, value]) => [key!, value!]);

/** Each Lucide sign that a web file imports or passes on, with the name it gets there. */
const webSigns = (file: string) =>
  [...read(file).matchAll(/(?:import|export) \{([^}]+)\} from 'lucide-react'/g)]
    .flatMap(([, list]) => list!.replace(/\/\/.*$/gm, '').split(','))
    .map((entry) => entry.trim())
    .filter((entry) => entry && !entry.startsWith('type '))
    .map((entry) => {
      const [lucide, as = lucide] = entry.split(' as ') as [string, string?];
      return { meaning: as!, sign: signOf(lucide) };
    });

describe('the signs of the phone', () => {
  it('are the drawings of the Lucide version that the web installs', () => {
    // A difference throws, and the error holds the fix command of the script.
    execFileSync(process.execPath, [resolve(root, 'scripts/build-signs.mjs'), '--check'], { stdio: 'pipe' });
  });

  it('hold every sign of the web lists', () => {
    const list = ['web/src/lib/conceptIcons.ts', 'web/src/lib/expenseIcon.tsx', 'web/src/lib/ratingIcon.tsx'].flatMap(webSigns);
    expect(list.length).toBeGreaterThan(50);
    // The gift is not an approved sign. It goes when the Wrap lines lose their sign.
    expect(list.filter(({ sign }) => !(sign in SIGNS)).map(({ sign }) => sign)).toEqual(['gift']);
  });

  it('give one meaning one sign in the web list', () => {
    const named = webSigns('web/src/lib/conceptIcons.ts').filter(({ meaning }) => meaning.endsWith('Sign'));
    expect(new Set(named.map(({ sign }) => sign)).size).toBe(named.length);
  });

  it('rate a set with the same five signs on web and phone', () => {
    const web = [...read('web/src/lib/ratingIcon.tsx').matchAll(/(\d): \{ Icon: (\w+)/g)].map(([, n, icon]) => [
      n,
      icon!.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase(),
    ]);
    const table = read('mobile/lib/ratingIcon.ts').split('export const RATING_SIGN')[1]!.split('};')[0]!;
    expect(web).toHaveLength(5);
    expect([...table.matchAll(/(\d): '([\w-]+)'/g)].map(([, n, sign]) => [n, sign])).toEqual(web);
  });

  it('show a concept with the same sign on web and phone, and draw the picks and the flag in both', () => {
    const web = rows('web/src/lib/conceptIcons.ts', 'CONCEPT_ICON:', /(\w+): lucide\((\w+)\)/g).map(([key, icon]) => [key, signOf(icon!)]);
    // The Wrap lines lose their sign, so the phone table has none for them.
    expect(web).toContainEqual(['wrap', 'gift']);
    const phone = rows('mobile/lib/conceptIcons.ts', 'CONCEPT_SIGN:', /(\w+): '([\w-]+)'/g);
    expect(phone).toHaveLength(5);
    expect(phone).toEqual(web.filter(([key]) => key !== 'wrap'));
    expect(rows('web/src/lib/conceptIcons.ts', 'CONCEPT_ICON:', /(\w+): drawn\('(\w+)'\)/g)).toEqual([['picks', 'picks'], ['meetUp', 'meet']]);
  });

  it('show an expense with the same sign on web and phone', () => {
    const web = rows('web/src/lib/expenseIcon.tsx', 'ICONS:', /(\w+): (\w+),/g).map(([key, icon]) => [key, signOf(icon!)]);
    expect(web).toHaveLength(6);
    expect(rows('mobile/lib/expenseIcon.ts', 'EXPENSE_SIGN:', /(\w+): '([\w-]+)'/g)).toEqual(web);
  });

  it('have the weight of the web, and stay out of the files the web loads', () => {
    expect(read('web/src/styles/base.css')).toMatch(new RegExp(`\\.festie-icon \\{\\s*stroke-width: var\\(--icon-stroke, ${SIGN_STROKE}\\)`));
    expect(read('shared/src/brand/index.ts')).not.toContain('./signs');
  });
});
