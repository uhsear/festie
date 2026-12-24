// Design sweep r5, mobile auth cluster: invalid border wins over focus, register announces field errors, shared copy.
import { describe, it, expect } from 'vitest';
import { read } from './read-source';

const norm = (p: string) => read(p).replace(/\r\n/g, '\n');

describe('r5 auth', () => {
  it('AuthField lists the invalid style after the focused one so red wins', () => {
    expect(norm('components/TextField.tsx')).toContain('[focused && styles.focused, isInvalid && styles.invalid]');
  });
  it('a field that cannot be edited looks disabled, with and without a row', () => {
    const src = norm('components/TextField.tsx');
    expect(src).toContain('disabled && [styles.disabled, styles.disabledText], ...stateStyle');
    expect(src).toContain('[styles.row, disabled && styles.disabled, ...stateStyle, rowStyle]');
  });
  it('register announces field errors on iOS', () => {
    expect(norm('app/(auth)/register.tsx')).toMatch(/useAnnounceIos\(error \?\? errors\.username[^)]*errors\.tosAccepted, attempt\)/);
  });
  it('login marks and focuses the password field after a failed sign-in', () => {
    const src = norm('app/(auth)/login.tsx');
    expect(src).toMatch(/catch \{[^}]*setInvalidField\('password'\);\s*passwordRef\.current\?\.focus\(\)/);
  });
  it('reset-password announces the expired state', () => {
    expect(norm('app/reset-password.tsx')).toContain('useAnnounce(expired || !token ? AUTH_COPY.expiredTitle : null)');
  });
  it('complete-signup renders the legal footer', () => {
    expect(norm('app/(auth)/complete-signup.tsx')).toContain('<GuestLegalFooter />');
  });
  it('the shared Terms row reads consent copy from AUTH_COPY', () => {
    const src = norm('components/DobTermsFields.tsx');
    expect(src).toContain('AUTH_COPY.tosAgreePrefix');
    expect(src).not.toMatch(/Terms of Service\n\s*<\/Text>/);
  });
  it.each(['app/(auth)/register.tsx', 'app/(auth)/complete-signup.tsx'])('%s reads failure copy from AUTH_COPY', (name) => {
    expect(norm(name)).toContain('AUTH_COPY.createFailed');
  });
});
