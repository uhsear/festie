import { describe, it, expect } from 'vitest';
import { shouldShowVerifyEmailBanner } from './verifyEmailBanner';

describe('shouldShowVerifyEmailBanner', () => {
  it('shows for an unverified email that is not dismissed', () => {
    expect(shouldShowVerifyEmailBanner({ email: 'a@b.co', emailVerified: false }, false)).toBe(true);
  });
  it('hides for a guest, no email, verified email or dismissal', () => {
    expect(shouldShowVerifyEmailBanner(null, false)).toBe(false);
    expect(shouldShowVerifyEmailBanner({ email: null, emailVerified: false }, false)).toBe(false);
    expect(shouldShowVerifyEmailBanner({ email: 'a@b.co', emailVerified: true }, false)).toBe(false);
    expect(shouldShowVerifyEmailBanner({ email: 'a@b.co', emailVerified: false }, true)).toBe(false);
  });
});
