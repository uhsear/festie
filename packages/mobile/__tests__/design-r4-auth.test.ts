// Design sweep r4, mobile auth cluster: shared field, iOS-only announcements, double-submit guards, DOB defaults.
import { describe, it, expect } from 'vitest';
import { read } from './read-source';

const norm = (p: string) => read(p).replace(/\r\n/g, '\n');
const screens = ['app/(auth)/login.tsx', 'app/(auth)/register.tsx', 'app/(auth)/forgot-password.tsx', 'app/(auth)/complete-signup.tsx', 'app/reset-password.tsx'];

describe('AuthField', () => {
  const field = norm('components/TextField.tsx');
  it('uses the 3:1 input border, not border.default', () => {
    expect(field).toContain('border.input');
    expect(field).not.toContain('border.default');
  });
  it.each(screens)('%s has no private input styles and no hard-coded password toggle strings', (name) => {
    const src = norm(name);
    expect(src).not.toMatch(/passwordRow|eyeButton|Show password|Hide password/);
    expect(src).toContain('<AuthField');
  });
});

describe('announcements', () => {
  it.each([...screens.slice(0, 3), 'app/reset-password.tsx', 'components/ProviderButtons.tsx'])(
    '%s announces errors on iOS only (Android has the live region)',
    (name) => {
      const src = norm(name);
      expect(src).toContain('useAnnounceIos(');
      expect(src).not.toContain('AccessibilityInfo.announceForAccessibility');
    },
  );
  it('complete-signup announces its errors and focuses a rejected username', () => {
    const src = norm('app/(auth)/complete-signup.tsx');
    expect(src).toContain('useAnnounceIos(formError ?? errors.username');
    expect(src).toMatch(/username: msg \}\)\);\n\s+usernameRef\.current\?\.focus\(\)/);
  });
});

describe('double submit', () => {
  it('login, forgot and register return early while busy', () => {
    expect(norm('app/(auth)/login.tsx')).toMatch(/handleLogin = async \(\) => \{[^]*?if \(isLoading\) return;/);
    expect(norm('app/(auth)/forgot-password.tsx')).toMatch(/handleSubmit = async \(\) => \{[^]*?if \(isLoading\) return;/);
    expect(norm('app/(auth)/register.tsx')).toMatch(/handleRegister = async \(\) => \{\n\s+if \(isLoading\) return;/);
  });
  it('reset-password guards with a ref and shows done before expired', () => {
    const src = norm('app/reset-password.tsx');
    expect(src).toContain('if (inFlight.current) return;');
    expect(src.indexOf('if (done) {')).toBeLessThan(src.indexOf('if (expired || !token) {'));
  });
});

describe('date of birth', () => {
  it('the shared DOB fields never commit a default date on close', () => {
    const src = norm('components/DobTermsFields.tsx');
    expect(src).toContain('const closeIosPicker = () => setShowIosPicker(false);');
    expect(src).not.toContain('defaultDob');
    expect(src).toContain("evt.type === 'set'");
    expect(src).toContain('android_ripple');
    expect(src).not.toContain('dobPressableFocused');
  });
  it('complete-signup shows the 18+ hint and lets the sentence toggle the box', () => {
    const src = norm('app/(auth)/complete-signup.tsx');
    const fields = norm('components/DobTermsFields.tsx');
    expect(fields).toContain('{AUTH_COPY.dobHint}');
    expect(fields).toContain('<Text style={styles.tosText} onPress={onToggleTos}>');
    expect(src).toContain('maxLength={30}');
  });
});

describe('provider buttons failure', () => {
  it('offers a retry with connection-aware copy', () => {
    const src = norm('components/ProviderButtons.tsx');
    expect(src).toContain('PROVIDER_COPY.loadFailed');
    expect(src).toContain('PROVIDER_COPY.tryAgain');
    expect(src).toContain('setAttempt((n) => n + 1)');
    expect(src).toContain('}, [attempt]);');
  });
});
