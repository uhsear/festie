// The sign-in screen must fit a large phone and name each field once.
import { describe, it, expect } from 'vitest';
import { read } from './read-source';

const norm = (p: string) => read(p).replace(/\r\n/g, '\n');

describe('sign-in layout', () => {
  const login = norm('app/(auth)/login.tsx');

  it('orders password, forgot, sign in, providers, create account, browse', () => {
    const marks = [
      'testID="login-password-input"',
      'style={styles.forgotButton}',
      'label={AUTH_COPY.signIn}',
      '<ProviderButtons',
      'style={styles.linkButton}',
      'style={styles.guestButton}',
    ].map((m) => login.indexOf(m));
    expect(marks).not.toContain(-1);
    expect(marks).toEqual([...marks].sort((a, b) => a - b));
  });

  it('login draws no tagline', () => {
    expect(login).not.toContain('AUTH_COPY.tagline');
  });

  it('a visible label is not repeated as the placeholder', () => {
    expect(norm('components/TextField.tsx')).not.toContain('placeholder={label}');
  });

  it('every provider button says Continue with', () => {
    const providers = norm('components/ProviderButtons.tsx');
    expect(providers).toContain('AppleAuthenticationButtonType.CONTINUE');
    expect(providers).not.toContain('SIGN_IN');
    expect(providers).not.toMatch(/\bregister\b\??:/);
    expect(norm('app/(auth)/register.tsx')).not.toMatch(/<ProviderButtons[^>]*\bregister\b/);
  });
});
