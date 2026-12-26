// Source-level guards for design sweep round 3: auth screens.
import { read } from './read-source';

describe('R3 auth screens (source-level guards)', () => {
  it.each(['login', 'register', 'forgot-password'])('%s marks the screen line as a heading', (name) => {
    expect(read(`app/(auth)/${name}.tsx`)).toMatch(/styles\.screenLine[^>]*accessibilityRole="header"/);
  });

  it('complete-signup dismisses the keyboard, uses next, and focuses DOB and Terms errors', () => {
    const src = read('app/(auth)/complete-signup.tsx');
    expect(read('components/DobTermsFields.tsx')).toContain('Keyboard.dismiss()');
    expect(src).toContain('returnKeyType="next"');
    expect(read('components/DobTermsFields.tsx')).toContain('styles.dobPressableError');
    expect(src).toContain("dobTermsRef.current?.focus(found.dateOfBirth ? 'dob' : 'tos')");
    expect(src).toContain('scrollRef={scrollRef}');
    expect(read('components/DobTermsFields.tsx')).toContain('AccessibilityInfo.setAccessibilityFocus(node)');
    expect(src).toContain('inputReadOnly');
    expect(src.indexOf('{formError ? (')).toBeGreaterThan(src.indexOf('<DobTermsFields'));
  });

  it('register email input turns autocorrect off', () => {
    const src = read('app/(auth)/register.tsx');
    const end = src.indexOf('keyboardType="email-address"');
    expect(src.slice(end - 120, end)).toContain('autoCorrect={false}');
  });

  it('login and reset-password take their copy from AUTH_COPY and mark the invalid field', () => {
    const login = read('app/(auth)/login.tsx');
    expect(login).toContain('AUTH_COPY.signInTitle');
    expect(login).toContain("invalid={invalidField === 'username'}");
    expect(login).not.toContain('>Forgot password?<');
    const reset = read('app/reset-password.tsx');
    expect(reset).toContain('AUTH_COPY.newPasswordIntro');
    // The field error alone marks the field: TextField draws the red border for any error.
    expect(reset).toContain("error={fieldError?.field === 'new' ? fieldError.message : undefined}");
    expect(read('components/TextField.tsx')).toContain('const isInvalid = invalid || !!error');
  });

  it('reset-password scrolls every state and offers a way back to sign in', () => {
    const src = read('app/reset-password.tsx');
    expect(src.match(/<ScrollView/g)?.length).toBe(3);
    expect(src).toContain('AUTH_COPY.backToSignIn');
  });

  it('forgot-password uses the shared quiet Button and returns focus to the email field', () => {
    const src = read('app/(auth)/forgot-password.tsx');
    expect(src).toMatch(/<Button\s+variant="quiet"\s+size="lg"\s+label=\{AUTH_COPY\.useDifferentEmail\}/);
    expect(src).toContain('emailRef.current?.focus()');
    expect(src).not.toContain("We'll send you a link");
  });

  it('ProviderButtons reserves height while loading and spins only the running provider', () => {
    const src = read('components/ProviderButtons.tsx');
    expect(src).toContain('styles.placeholder');
    expect(src).toContain("loading={busyProvider === 'google'}");
  });

  it('InviteCard tells a guest the next step', () => {
    expect(read('components/InviteCard.tsx')).toContain('AUTH_COPY.inviteNextStep');
  });
});
