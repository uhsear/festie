// Design sweep r6, mobile auth cluster: field-level errors, repeat announcements, shared copy, ripple.
import { describe, it, expect } from 'vitest';
import { read } from './read-source';

const norm = (p: string) => read(p).replace(/\r\n/g, '\n');
const screens = [
  'app/(auth)/login.tsx',
  'app/(auth)/register.tsx',
  'app/(auth)/forgot-password.tsx',
  'app/(auth)/complete-signup.tsx',
  'app/reset-password.tsx',
  'components/GuestLegalFooter.tsx',
];

describe('r6 auth', () => {
  it.each(screens)('%s uses Button or AppPressable, never a raw press', (p) => {
    const src = norm(p);
    expect(src).not.toMatch(/Touchable|<Pressable/);
    expect(src).toMatch(/<(Button|AppPressable)\b/);
  });

  it('login and reset show validation under the field and keep the banner for server errors', () => {
    const login = norm('app/(auth)/login.tsx');
    expect(login).toContain("error={fieldError?.field === 'username' ? fieldError.message : undefined}");
    expect(login).toContain("error={fieldError?.field === 'password' ? fieldError.message : undefined}");
    const reset = norm('app/reset-password.tsx');
    expect(reset).toContain("error={fieldError?.field === 'new' ? fieldError.message : undefined}");
    expect(reset).toContain("error={fieldError?.field === 'confirm' ? fieldError.message : undefined}");
  });

  it('login and register dismiss the keyboard only after validation passes', () => {
    for (const p of ['app/(auth)/login.tsx', 'app/(auth)/register.tsx']) {
      const src = norm(p);
      expect(src.indexOf('Keyboard.dismiss();', src.indexOf('const handle'))).toBeGreaterThan(src.indexOf('focus', src.indexOf('const handle')));
    }
  });

  it('useAnnounceIos takes an attempt counter so a repeated message is spoken again', () => {
    expect(norm('hooks/useAnnounce.ts')).toContain('[message, attempt]');
    for (const p of ['app/(auth)/login.tsx', 'app/(auth)/forgot-password.tsx', 'app/reset-password.tsx']) {
      expect(norm(p)).toMatch(/useAnnounceIos\([^;]*attempt\)/);
    }
  });

  it('register and complete-signup scroll to a DOB or Terms error', () => {
    expect(norm('app/(auth)/register.tsx')).toContain("dobTermsRef.current?.focus(field === 'dateOfBirth' ? 'dob' : 'tos')");
    expect(norm('app/(auth)/complete-signup.tsx')).toContain("dobTermsRef.current?.focus(found.dateOfBirth ? 'dob' : 'tos')");
    for (const p of ['app/(auth)/register.tsx', 'app/(auth)/complete-signup.tsx']) {
      expect(norm(p)).toContain('scrollRef={scrollRef}');
      expect(norm(p)).toContain('ref={scrollRef}');
    }
    const fields = norm('components/DobTermsFields.tsx');
    expect(fields).toContain('scrollRef.current?.scrollTo({ y: Math.max(0, rowY.current[row] - t.spacing[6]), animated: !reduceMotion })');
    expect(fields).toContain('AccessibilityInfo.setAccessibilityFocus(node)');
    expect(fields).toContain('rowY.current.dob = e.nativeEvent.layout.y;');
    expect(fields).toContain('rowY.current.tos = e.nativeEvent.layout.y;');
  });

  it('visible labels are contained in accessible names', () => {
    const tabs = norm('components/AuthTabs.tsx');
    expect(tabs).toContain("{ value: 'login', label: AUTH_COPY.signIn }");
    expect(tabs).toContain("{ value: 'register', label: AUTH_COPY.createAccount }");
    expect(tabs).not.toContain('a11yLabel');
    expect(norm('app/reset-password.tsx')).not.toContain('Go to sign in');
  });

  it('Terms and Privacy open from the same helper in separate 44pt links', () => {
    for (const p of ['components/DobTermsFields.tsx']) {
      const src = norm(p);
      expect(src).toContain('openPage(GUEST_LEGAL_COPY.termsPath)');
      expect(src).toContain('openPage(GUEST_LEGAL_COPY.privacyPath)');
      expect(src).not.toContain("router.push('/privacy')");
      expect(src).not.toContain('opens in browser');
      expect(src).toContain('legalLink: { minHeight: 44');
    }
  });

  it('the iOS picker keeps Done off until a date is picked', () => {
    for (const p of ['components/DobTermsFields.tsx']) {
      const src = norm(p);
      expect(src).toContain('disabled={!dob}');
      expect(src).toContain('AUTH_COPY.pickDate');
    }
  });

  it('register and complete-signup share one DOB and Terms component', () => {
    for (const p of ['app/(auth)/register.tsx', 'app/(auth)/complete-signup.tsx']) {
      const src = norm(p);
      expect(src).toContain('<DobTermsFields');
      expect(src).not.toContain('DateTimePicker');
      expect(src).not.toContain('tosCheckbox');
    }
  });

  it('complete-signup checks the username on blur and toasts an expired signup', () => {
    const src = norm('app/(auth)/complete-signup.tsx');
    expect(src).toContain('onBlur={() => {');
    expect(src).toContain('showToast(message');
    expect(src).not.toContain('Alert.alert');
  });

  it('reset-password carries the brand block over the form and the page form of its two ends', () => {
    const src = norm('app/reset-password.tsx');
    expect(src.match(/<BrandWordmark \/>/g)?.length).toBe(1);
    expect(src.match(/<AuthDone picture="(done|notFound)" title=/g)).toHaveLength(2);
  });

  it('InviteCard offers the lineup to guests and shares copy through AUTH_COPY', () => {
    const src = norm('components/InviteCard.tsx');
    expect(src).toContain('AUTH_COPY.inviteSeeLineup');
    expect(src).toContain('AUTH_COPY.inviteSavedSpot');
    expect(src).not.toContain('Crew invitation');
    expect(norm('components/ProviderButtons.tsx')).toContain('AUTH_COPY.signInFailed');
  });
});
