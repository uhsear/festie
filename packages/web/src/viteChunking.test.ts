import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ILLUSTRATION_ART, LAZY_ONLY_SHARED, NAVIGATE_FALLBACK_DENYLIST } from '../chunking';

const sharedSrc = path.resolve(__dirname, '../../shared/src');

describe('web chunking config', () => {
  // A renamed file would silently drop out of the list and its code would load on first paint again.
  it.each(['utils/planSnapshot.ts', 'utils/planImport.ts', 'utils/email.ts', 'services/sharing.ts'])(
    'keeps %s out of the festie-shared group',
    (file) => {
      expect(existsSync(path.join(sharedSrc, file))).toBe(true);
      expect(LAZY_ONLY_SHARED.test(path.join(sharedSrc, file))).toBe(true);
    },
  );

  it('moves the empty-state art out of festie-shared', () => {
    const svgs = path.join(sharedSrc, 'illustrations/svgs.ts');
    expect(existsSync(svgs)).toBe(true);
    expect(ILLUSTRATION_ART.test(svgs)).toBe(true);
    expect(ILLUSTRATION_ART.test(path.join(sharedSrc, 'illustrations/index.ts'))).toBe(false);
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
