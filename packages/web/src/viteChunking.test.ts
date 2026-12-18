import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LAZY_ONLY_SHARED, NAVIGATE_FALLBACK_DENYLIST, SHARED_SIDE_EFFECT_FREE } from '../chunking';

const sharedSrc = path.resolve(__dirname, '../../shared/src');

describe('web chunking config', () => {
  // A renamed file would silently drop out of the list and its code would load on first paint again.
  it.each([
    'utils/planSnapshot.ts',
    'utils/planImport.ts',
    'utils/email.ts',
    'services/sharing.ts',
    'services/admin.ts',
    'utils/admin.ts',
    'utils/auditActions.ts',
    'utils/analyticsNormalize.ts',
    'utils/pickInsight.ts',
    'hooks/useAdminUserList.ts',
  ])(
    'keeps %s out of the festie-shared group',
    (file) => {
      expect(existsSync(path.join(sharedSrc, file))).toBe(true);
      expect(LAZY_ONLY_SHARED.test(path.join(sharedSrc, file))).toBe(true);
    },
  );

  // The sign-in and account flows run on first paint and need withReauth, which lives apart from the admin API for this reason.
  it('keeps services/reauth.ts in the festie-shared group, since first-paint code imports it', () => {
    expect(existsSync(path.join(sharedSrc, 'services/reauth.ts'))).toBe(true);
    expect(LAZY_ONLY_SHARED.test(path.join(sharedSrc, 'services/reauth.ts'))).toBe(false);
  });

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

  it('leaves server-owned paths to the network, including the Discord bot links', () => {
    for (const p of ['/discord/signin', '/discord/link', '/f/some-fest', '/s/abc', '/join/CODE']) {
      expect(NAVIGATE_FALLBACK_DENYLIST.some((re) => re.test(p)), p).toBe(true);
    }
    for (const p of ['/', '/cards', '/discordant']) {
      expect(NAVIGATE_FALLBACK_DENYLIST.some((re) => re.test(p)), p).toBe(false);
    }
  });
});
