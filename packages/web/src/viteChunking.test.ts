import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { NAVIGATE_FALLBACK_DENYLIST, SHARED_SIDE_EFFECT_FREE } from '../chunking';

const sharedSrc = path.resolve(__dirname, '../../shared/src');

describe('web chunking config', () => {
  // rolldown drops a shared module nothing uses. A module imported only for its effect would vanish, so the list
  // excludes the one that is (zodJitless) and this scan fails if a second bare import of shared code appears.
  it('treats every shared module except zodJitless as free of import-time effects', () => {
    expect(SHARED_SIDE_EFFECT_FREE.test(path.join(sharedSrc, 'stores/crewStore.ts'))).toBe(true);
    expect(SHARED_SIDE_EFFECT_FREE.test(path.join(sharedSrc, 'zodJitless.ts'))).toBe(false);
    expect(SHARED_SIDE_EFFECT_FREE.test('C:\\repo\\packages\\shared\\src\\stores\\crewStore.ts')).toBe(true);
    expect(SHARED_SIDE_EFFECT_FREE.test('C:\\repo\\packages\\shared\\src\\zodJitless.ts')).toBe(false);
  });

  it('has no bare import of shared code besides zodJitless', () => {
    const roots = [sharedSrc, path.resolve(__dirname)];
    const bare: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
          for (const m of readFileSync(full, 'utf8').matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) {
            if (/^(\.|@festie\/shared)/.test(m[1]!)) bare.push(`${path.basename(full)}: ${m[1]}`);
          }
        }
      }
    };
    roots.forEach(walk);
    expect(bare.filter((line) => !/zodJitless|\.css$/.test(line))).toEqual([]);
  });

  // A shared module that first-load code uses at all goes into festie-shared whole, with everything it imports. These files
  // need a few lines of a large module, so the lines live in a small one. The large one re-exports them: import them by path
  // from the small one, because a barrel import can also split the entry into more first-load files.
  it('keeps the large crew, money and rating modules out of the first-load files', () => {
    const small = ['utils/crewCopy', 'utils/writeOutcome', 'utils/crewNotices', 'utils/priorityOrder', 'services/ratingsMemory'];
    const large = /\/(crewManage|crewWrites|crewActivity|crewNudges|polls|money|paymentLinks|ratings)$/;
    const read = (file: string) => readFileSync(file, 'utf8');
    const moved = small.flatMap((m) =>
      [...read(path.join(sharedSrc, `${m}.ts`)).matchAll(/^export (?:const|let|function|type|interface) (\w+)/gm)].map((e) => e[1]!),
    );
    expect(moved).toEqual(expect.arrayContaining(['crewCopy', 'writeOutcomeOf', 'crewNoticeText', 'PRIORITY_WEIGHT', 'clearRatingsCache']));
    const firstLoad = [
      ...[
        ...small,
        'stores/crewStore',
        'stores/festivalDataStore',
        'hooks/useRevocationRealtime',
        'utils/meetingPointEdit',
        'utils/crewPlan',
        'utils/discover',
      ].map((m) => path.join(sharedSrc, `${m}.ts`)),
      path.resolve(__dirname, 'lib/toastContext.tsx'),
      path.resolve(__dirname, 'components/features/OfflineBanner.tsx'),
    ];
    const wrong: string[] = [];
    for (const file of firstLoad) {
      for (const [, names, from] of read(file).matchAll(/^(?:import|export) (?!type )([^;]*?) from '([^']+)'/gm)) {
        const viaLarge = large.test(from!);
        const viaBarrel = !small.some((m) => path.basename(m) === path.basename(from!)) && moved.some((n) => new RegExp(`\\b${n}\\b`).test(names!));
        if (viaLarge || viaBarrel) wrong.push(`${path.basename(file)}: ${names} from ${from}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('leaves server-owned paths to the network, including the Discord bot links', () => {
    for (const p of ['/discord/signin', '/discord/link', '/f/some-fest', '/s/abc', '/join/CODE', '/festival/f1']) {
      expect(NAVIGATE_FALLBACK_DENYLIST.some((re) => re.test(p)), p).toBe(true);
    }
    for (const p of ['/', '/cards', '/discordant', '/festival-mode']) {
      expect(NAVIGATE_FALLBACK_DENYLIST.some((re) => re.test(p)), p).toBe(false);
    }
  });
});
