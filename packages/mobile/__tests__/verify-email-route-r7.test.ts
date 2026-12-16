import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

describe('r7: verify-email deep link', () => {
  it('screen reads ?token, calls verifyEmail and shows each outcome with AUTH_COPY', () => {
    const src = read('app/verify-email.tsx');
    expect(src).toContain('useLocalSearchParams<{ token?: string }>()');
    expect(src).toContain('.verifyEmail(token)');
    for (const key of ['verifyEmailDone', 'verifyEmailMovedTitle', 'verifyEmailExpiredTitle', 'verifyEmailTakenTitle', 'openFestie', 'backToSignIn']) {
      expect(src).toContain(`AUTH_COPY.${key}`);
    }
    expect(src).toContain('err.status === 400 || err.status === 409');
  });

  it('Android has an https festie.us /verify-email intent filter with autoVerify', () => {
    const filters = JSON.parse(read('app.json')).expo.android.intentFilters;
    const hit = filters.find((f: any) => f.data.some((d: any) => d.host === 'festie.us' && d.pathPrefix === '/verify-email'));
    expect(hit?.autoVerify).toBe(true);
  });
});
