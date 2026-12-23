// Source-level guards for the signed-out Privacy / Terms / Help footer.
import { read } from './read-source';

describe('guest legal footer (source-level guards)', () => {
  const src = read('components/GuestLegalFooter.tsx');

  it('uses the shared copy, typeStyle and 44pt targets', () => {
    expect(src).toContain('GUEST_LEGAL_COPY');
    expect(src).toContain("typeStyle('caption')");
    expect(src).toContain('minHeight: 44');
    expect(src).toContain('minWidth: 44');
  });

  it('opens privacy in-app, terms in the in-app browser, help by mail', () => {
    expect(src).toContain("router.push('/privacy')");
    expect(src).toContain('WebBrowser.openBrowserAsync');
    expect(src).toContain('Linking.openURL(helpHref)');
  });

  it('handles a failed mail or browser open and lets caption text scale fully', () => {
    expect(src).toMatch(/Linking\.openURL\(helpHref\)\.catch\(/);
    expect(src).toContain('ACCOUNT_COPY.contactSupportNoMail(SUPPORT_EMAIL)');
    expect(src).not.toMatch(/void Linking\.openURL/);
    expect(src).not.toContain('maxFontSizeMultiplier');
  });

  it('shows on login and on the festival picker for guests only', () => {
    expect(read('app/(auth)/login.tsx')).toContain('<GuestLegalFooter />');
    const list = read('components/FestivalList.tsx');
    expect(list).toContain('useAuthStore((s) => !s.user)');
    expect(list).toContain('{isGuest ? <GuestLegalFooter /> : null}');
  });

  it('keeps the picker footer and load error clear of the floating iOS tab bar', () => {
    const list = read('components/FestivalList.tsx');
    // The list, the failed load and the empty state all end in the past row.
    expect(list.match(/contentInsetAdjustmentBehavior="automatic"/g)).toHaveLength(3);
    expect(list).toContain('IOS_NATIVE_TAB_BAR_HEIGHT + insets.bottom');
  });

  it('also shows on register and forgot-password, as on web', () => {
    expect(read('app/(auth)/register.tsx')).toContain('<GuestLegalFooter />');
    expect(read('app/(auth)/forgot-password.tsx')).toContain('<GuestLegalFooter />');
  });

  it('opens Terms through the footer opener from register, complete-signup, Account and the privacy screen', () => {
    expect(src).toMatch(/export async function openPage/);
    for (const file of ['components/DobTermsFields.tsx', 'app/(tabs)/account.tsx', 'app/privacy.tsx']) {
      const text = read(file);
      expect(text).toContain('openPage(GUEST_LEGAL_COPY.termsPath)');
      expect(text).not.toMatch(/Linking\.openURL\((TERMS_URL|SUPPORT_URL_TERMS)\)/);
    }
  });

  it('labels the forgot-password email field visibly, as web does', () => {
    expect(read('app/(auth)/forgot-password.tsx')).toContain('AUTH_COPY.emailLabel');
  });

  it('writes the register Terms and Privacy links inline so the sentence wraps as prose', () => {
    const text = read('app/(auth)/register.tsx');
    const fields = read('components/DobTermsFields.tsx');
    expect(fields.match(/accessibilityRole="link"/g)).toHaveLength(2);
    expect(text.match(/accessibilityRole="link"/g)).toHaveLength(1);
    expect(text).not.toContain('tosTextWrap');
    expect(fields).not.toContain('tosTextWrap');
  });

  it('shows the aqua focus state on every auth input, as login does', () => {
    const field = read('components/TextField.tsx');
    expect(field).toContain('styles.focused');
    expect(field).toContain('onFocus={');
    expect(field).toContain('onBlur={');
    for (const file of ['app/(auth)/forgot-password.tsx', 'app/reset-password.tsx', 'app/(auth)/complete-signup.tsx']) {
      expect(read(file)).toContain('<AuthField');
    }
  });

  it('words forgot-password validation errors as actions from shared copy', () => {
    const text = read('app/(auth)/forgot-password.tsx');
    expect(text).toContain('AUTH_COPY.forgotEmailRequired');
    expect(text).toContain('AUTH_COPY.forgotEmailInvalid');
    expect(text).not.toContain("'Email is required'");
  });
});
