import { describe, it, expect, afterAll } from 'vitest';
import { AUTH_COPY } from '../constants/authCopy';
import {
  REGISTER_COPY,
  firstInvalidField,
  isAtLeast18,
  validateRegister,
  validateSignupBasics,
  type RegisterFields,
} from './registerValidation';

const NOW = new Date(2026, 9, 28);
const valid: RegisterFields = {
  username: 'alice',
  email: 'a@b.co',
  password: 'mosh-pit-2026',
  dateOfBirth: '1995-01-01',
  tosAccepted: true,
};

describe('validateRegister', () => {
  it('accepts a complete form', () => {
    expect(validateRegister(valid, NOW)).toEqual({});
  });

  it('reports every missing field at once', () => {
    const errors = validateRegister(
      { username: '', email: '', password: '', dateOfBirth: '', tosAccepted: false },
      NOW,
    );
    expect(Object.keys(errors).sort()).toEqual(['dateOfBirth', 'email', 'password', 'tosAccepted', 'username']);
    expect(errors.username).toBe(REGISTER_COPY.usernameRequired);
    expect(errors.email).toBe(AUTH_COPY.emailRequired);
    expect(errors.tosAccepted).toBe('Accept the Terms of Service and Privacy Policy to continue');
  });

  it('checks the password policy and has no confirm field', () => {
    expect(validateRegister({ ...valid, password: 'short' }, NOW).password).toBe('Password must be at least 8 characters');
    expect(Object.keys(validateRegister(valid, NOW))).not.toContain('confirmPassword');
  });

  it('trims the username and checks its shape', () => {
    expect(validateRegister({ ...valid, username: '  alice  ' }, NOW).username).toBeUndefined();
    expect(validateRegister({ ...valid, username: 'a' }, NOW).username).toBe(AUTH_COPY.usernameInvalid);
  });

  it('rejects a malformed email', () => {
    expect(validateRegister({ ...valid, email: 'nope' }, NOW).email).toBe(REGISTER_COPY.emailInvalid);
  });

  it('rejects under 18 and accepts exactly 18 today', () => {
    expect(isAtLeast18('2008-10-29', NOW)).toBe(false);
    expect(isAtLeast18('2008-10-28', NOW)).toBe(true);
    expect(validateRegister({ ...valid, dateOfBirth: '2015-01-01' }, NOW).dateOfBirth).toBe(REGISTER_COPY.under18);
  });

  it('rejects a malformed date', () => {
    expect(isAtLeast18('1995-1-1', NOW)).toBe(false);
  });
});

describe('validateSignupBasics', () => {
  it('checks only username, age and Terms', () => {
    expect(validateSignupBasics({ username: ' ', dateOfBirth: '2008-10-29', tosAccepted: false }, NOW)).toEqual({
      username: REGISTER_COPY.usernameRequired,
      dateOfBirth: REGISTER_COPY.under18,
      tosAccepted: REGISTER_COPY.tosRequired,
    });
    expect(validateSignupBasics(valid, NOW)).toEqual({});
  });

  it('asks for the full year when the birth year is before 1900', () => {
    expect(validateSignupBasics({ ...valid, dateOfBirth: '0090-01-01' }, NOW)).toEqual({ dateOfBirth: REGISTER_COPY.dobYear });
    expect(validateSignupBasics({ ...valid, dateOfBirth: '1899-12-31' }, NOW)).toEqual({ dateOfBirth: REGISTER_COPY.dobYear });
    expect(validateSignupBasics({ ...valid, dateOfBirth: '1900-01-01' }, NOW)).toEqual({});
  });
});

describe('firstInvalidField', () => {
  it('returns the earliest field in the given order', () => {
    expect(firstInvalidField({ tosAccepted: 'x', email: 'y' }, ['username', 'email', 'tosAccepted'])).toBe('email');
    expect(firstInvalidField({}, ['username'])).toBeUndefined();
  });
});

describe('isAtLeast18 uses the local calendar date in any zone', () => {
  const originalTz = process.env.TZ;
  afterAll(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  for (const tz of ['Asia/Tokyo', 'America/Los_Angeles']) {
    it(`under ${tz}`, () => {
      process.env.TZ = tz;
      const now = new Date(2026, 9, 31, 0, 30);
      expect(isAtLeast18('2008-10-31', now)).toBe(true);
      expect(isAtLeast18('2008-11-01', now)).toBe(false);
    });
  }
});
