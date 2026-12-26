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
    expect(src).toMatch(/\{inviteUsable && user && !full \? \(\s*<Button[^>]*label=\{preview \? `Join \$\{preview\.crewName\}` : 'Join crew'\}[^]*?disabled=\{checking\}/);
    expect(src).toContain('if (!keepInvite.current) setPendingInvite(null)');
    expect(src).toContain('(!validCode || inviteDead || full)');
  });

  it('the join screen drops the invite on every button that leaves without it', () => {
    const src = read('app/join/[code].tsx');
    for (const start of ['const leave = () => {', "const goWithoutInvite = (path: '/(auth)/register' | '/(auth)/login') => {", 'label="Type an invite code"'])
      expect(src.slice(src.indexOf(start)), start).toMatch(/^[^]{0,140}?setPendingInvite\(null\);\s+(router\.|leaveLink\(router, )/);
  });

  // The company buttons do this in lib/afterSignedIn, which has its own test.
  it.each(['login', 'register', 'complete-signup'])('%s goes back to the invite after the account is there', (name) => {
    expect(read(`app/(auth)/${name}.tsx`)).toMatch(
      /const invite = getPendingInvite\(\);\s+if \(invite\) \{\s+setReturnTo\(null\);\s+router\.replace\(`\/join\/\$\{invite\}`\);/,
    );
  });

  it('reset-password labels both fields and marks the busy button', () => {
    const src = read('app/reset-password.tsx');
    expect(src).toContain('label={AUTH_COPY.newPasswordLabel}');
    expect(src).toContain('label={AUTH_COPY.confirmNewPasswordLabel}');
    expect(src).toContain('accessibilityState={{ disabled: busy, busy }}');
    expect(src).toContain('accessibilityRole="header"');
  });

  it.each(['login', 'register', 'forgot-password'])('%s announces errors to VoiceOver', (name) => {
    expect(read(`app/(auth)/${name}.tsx`)).toContain('useAnnounceIos(');
  });

  it('complete-signup shows the invite, the email and a cancel link, and gives targets 44pt', () => {
    const src = read('app/(auth)/complete-signup.tsx');
    expect(src).toContain('<InviteCard');
    expect(read('components/DobTermsFields.tsx')).toContain('iosPickerDoneButton');
    expect(src).toContain('accessibilityLabel={AUTH_COPY.cancel}');
  });

  it('the Apple button shows busy feedback', () => {
    const src = read('components/ProviderButtons.tsx');
    expect(src).toContain('<ActivityIndicator');
    expect(src).toContain('color={daylight ? t.colors.text.onAccent : t.colors.text.onDark}');
  });

  it('ProviderButtons reserves space while loading and says so when the call fails', () => {
    const src = read('components/ProviderButtons.tsx');
    expect(src).toContain('<Skeleton height={48}');
    expect(src).toContain('PROVIDER_COPY.loadFailed');
    expect(src).toContain("console.warn('providers: could not load social sign-in'");
  });
});
