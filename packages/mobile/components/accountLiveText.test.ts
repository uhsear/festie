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

  it('identity card speaks the Admin badge in the label of its button, because iOS never reads a label nested inside one', () => {
    const src = read('components/AccountIdentityCard.tsx');
    expect(src).toMatch(/accessibilityLabel=\{`Account\. Signed in as [^\n]*\$\{isAdmin \? ', Administrator' : ''\}`\}/);
    expect(src).toContain('<View style={styles.chipAdmin}>');
  });

  it('visible labels are the accessible names on account rows', () => {
    for (const f of accountFiles) {
      const src = read(`components/${f}`);
      expect(src, f).not.toMatch(/accessibilityLabel=\{open \?/);
    }
  });
});

describe('organizer, sign-in and crew messages reach VoiceOver', () => {
  it.each([
    ['app/discord/[action].tsx', '<LiveText style={styles.error} accessibilityLiveRegion="assertive">'],
    ['components/admin/ReauthDialog.tsx', '<LiveText style={styles.error} accessibilityLiveRegion="assertive">'],
    ['components/CrewActivity.tsx', /<LiveText style=\{styles\.empty\}>\s*Couldn&apos;t load older activity/],
    ['components/OfflineReadinessCard.tsx', '<LiveText style={styles.notice}>'],
    ['app/manage/index.tsx', "<LiveText kind={resendNote.error ? 'error' : 'status'} style={styles.body}>"],
  ])('%s announces through LiveText', (file, expected) => {
    expect(read(file)).toMatch(expected);
  });

  it('profile speaks the first field error on every failed save, and the changed-elsewhere card', () => {
    const src = read('app/manage/profile.tsx');
    expect(src).toContain('useAnnounceIos(tried ? Object.values(errors).find(Boolean) : null, attempt);');
    expect(src).toContain('useAnnounceIos(changedElsewhere ? COPY.changedElsewhere : null);');
    expect(src).toContain('setAttempt((n) => n + 1);');
    expect(src.indexOf('useAnnounceIos(changedElsewhere')).toBeLessThan(src.indexOf('if (!canEdit)'));
  });

  it('team speaks the invite email error on every failed add', () => {
    const src = read('app/manage/team.tsx');
    expect(src).toContain('useAnnounceIos(emailInvalid ? COPY.emailInvalid : null, attempt);');
    expect(src).toContain('setAttempt((n) => n + 1);');
    expect(src.indexOf('useAnnounceIos(emailInvalid')).toBeLessThan(src.indexOf('if (loadError)'));
  });

  it('SMS handoff speaks its result', () => {
    expect(read('components/SmsHandoff.tsx')).toContain('useAnnounceIos(status?.text);');
  });
});
