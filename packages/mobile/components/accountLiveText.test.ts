import { describe, it, expect } from 'vitest';
import { read } from '../__tests__/read-source';

// Source-level guards: mobile tests run in plain node with no RN render harness.
describe('account messages reach VoiceOver', () => {
  const accountFiles = ['AccountDangerSection', 'AccountDisplayNameSection', 'AccountPasswordSection', 'AccountDataSection'].map(
    (f) => `${f}.tsx`,
  );

  it('LiveText sets the alert role and announces on iOS', () => {
    const src = read('components/LiveText.tsx');
    expect(src).toContain("accessibilityRole={kind === 'error' ? 'alert' : undefined}");
    expect(src).toContain('announceForAccessibility');
  });

  it.each(['AccountDangerSection', 'AccountDisplayNameSection', 'AccountEmailSection', 'AccountPasswordSection', 'AccountSignInMethodsSection', 'AccountPublicScheduleSection', 'AccountDevicesSection'])(
    '%s uses LiveText, not a bare Android-only live region',
    (name) => {
      const src = read(`components/${name}.tsx`);
      expect(src).toContain('LiveText');
      expect(src).not.toContain('accessibilityLiveRegion=');
    },
  );

  it('identity card announces its messages through LiveText', () => {
    const src = read('components/AccountIdentityCard.tsx');
    expect(src).toContain('<LiveText style={styles.error}>');
    expect(src).toContain('<LiveText kind="status" style={styles.hint}>');
    expect(src).not.toContain('accessibilityLiveRegion=');
  });

  it('identity card keeps Remove photo outside the accessible summary group', () => {
    const src = read('components/AccountIdentityCard.tsx');
    expect(src.indexOf('styles.identityGroup')).toBeLessThan(src.indexOf('styles.photoLine'));
    expect(src).not.toMatch(/style=\{styles\.identityText\}\s+accessible/);
  });

  it('visible labels are the accessible names on account rows', () => {
    for (const f of accountFiles) {
      const src = read(`components/${f}`);
      expect(src, f).not.toMatch(/accessibilityLabel=\{open \?/);
    }
  });
});
