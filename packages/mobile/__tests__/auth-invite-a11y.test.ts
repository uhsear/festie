// Source-level guards for design sweep round 2: auth screens and the invite flow.
import { read } from './read-source';

describe('R2 auth and invite (source-level guards)', () => {
  it('InviteCard reserves its height while loading and caps every Text', () => {
    const src = read('components/InviteCard.tsx');
    expect(src).toContain('AUTH_COPY.inviteChecking');
    expect(src).toContain('minHeight: 120');
    expect(src).not.toMatch(/status === 'loading'\) return null/);
    expect(src.match(/maxFontSizeMultiplier=\{MAX_FONT_SCALE\}/g)?.length).toBeGreaterThanOrEqual(5);
  });

  it('the join screen disables Join while checking, clears the invite on leave and offers a way out when full', () => {
    const src = read('app/join/[code].tsx');
    expect(src).toContain('disabled={full || checking}');
    expect(src).toContain('if (!keepInvite.current) setPendingInvite(null)');
    expect(src).toContain('(!validCode || inviteDead || full)');
  });

  it('reset-password labels both fields and marks the busy button', () => {
    const src = read('app/reset-password.tsx');
    expect(src).toContain('{AUTH_COPY.newPasswordLabel}\n        </Text>');
    expect(src).toContain('{AUTH_COPY.confirmNewPasswordLabel}\n        </Text>');
    expect(src).toContain('accessibilityState={{ disabled: busy, busy }}');
    expect(src).toContain('accessibilityRole="header"');
  });

  it.each(['login', 'register', 'forgot-password'])('%s announces errors to VoiceOver', (name) => {
    expect(read(`app/(auth)/${name}.tsx`)).toContain('announceForAccessibility');
  });

  it('complete-signup shows the invite, the email and a cancel link, and gives targets 44pt', () => {
    const src = read('app/(auth)/complete-signup.tsx');
    expect(src).toContain('<InviteCard');
    expect(src).toContain('hitSlop={TOS_LINK_HIT_SLOP}');
    expect(src).toContain('iosPickerDoneButton');
    expect(src).toContain('accessibilityLabel="Cancel"');
  });

  it('the Apple button shows busy feedback', () => {
    expect(read('components/ProviderButtons.tsx')).toContain('<ActivityIndicator');
  });
});
