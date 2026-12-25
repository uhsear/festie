// The sign-in screen must fit a large phone and name each field once.
import { describe, it, expect } from 'vitest';
import { read } from './read-source';

const norm = (p: string) => read(p).replace(/\r\n/g, '\n');

describe('sign-in layout', () => {
  const login = norm('app/(auth)/login.tsx');

  it('orders name, title, invite, switch, providers, password, sign in, forgot, browse, legal links', () => {
    const marks = [
      '<BrandWordmark',
      'text={AUTH_COPY.tagline}',
      '<InviteCard',
      '<AuthTabs active="login"',
      '<ProviderButtons',
      'testID="login-password-input"',
      '<AuthNotice text={error}',
      'label={AUTH_COPY.signIn}',
      'style={own.forgotButton}',
      'label={AUTH_COPY.browseAsGuest}',
      '<GuestLegalFooter',
    ].map((m) => login.indexOf(m));
    expect(marks).not.toContain(-1);
    expect(marks).toEqual([...marks].sort((a, b) => a - b));
  });

  it.each([
    ['login', 'signInTitle'],
    ['register', 'createYourAccount'],
  ])('%s has the tagline as its title and says its purpose', (name, spoken) => {
    const src = norm(`app/(auth)/${name}.tsx`);
    expect(src).toMatch(
      new RegExp(`accessibilityRole="header"\\s*accessibilityLabel=\\{AUTH_COPY\\.${spoken}\\}\\s*>\\s*<DisplayWords text=\\{AUTH_COPY\\.tagline\\}`),
    );
    expect(src.match(/accessibilityRole="header"/g)).toHaveLength(1);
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
