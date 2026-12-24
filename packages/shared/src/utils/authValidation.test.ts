import { describe, it, expect } from 'vitest';
import { displayNameError, usernameError, validateNewPassword, validatePasswordChange, registerErrorField } from './authValidation';
import { ACCOUNT_COPY } from '../constants/accountSettings';
import { AUTH_COPY } from '../constants/authCopy';

describe('usernameError', () => {
  it.each(['ab', 'dj-x_1 b', ' alice '])('accepts %j', (v) => {
    expect(usernameError(v)).toBeNull();
  });
  it.each(['a', 'a'.repeat(31), 'two  spaces', 'émile', 'a.b'])('rejects %j', (v) => {
    expect(usernameError(v)).toBe(AUTH_COPY.usernameInvalid);
  });
});

describe('validateNewPassword', () => {
  it('requires a password', () => {
    expect(validateNewPassword('', '')).toEqual({ password: 'Password is required' });
  });
  it('requires 8 characters', () => {
    expect(validateNewPassword('short', 'short')).toEqual({ password: 'Password must be at least 8 characters' });
  });
  it('rejects a common password', () => {
    expect(validateNewPassword('password123', 'password123')).toEqual({
      password: 'That password is too common — please choose something harder to guess',
    });
  });
  it('applies the username context', () => {
    expect(validateNewPassword('alice-rocks-99', 'alice-rocks-99', { username: 'alice' })).toEqual({
      password: 'Password must not contain your username',
    });
  });
  it('requires a match', () => {
    expect(validateNewPassword('longenough', 'different')).toEqual({ confirmPassword: 'Passwords do not match' });
  });
  it('passes', () => {
    expect(validateNewPassword('longenough', 'longenough')).toEqual({});
  });
});

describe('validatePasswordChange', () => {
  it('requires the current password', () => {
    expect(validatePasswordChange('', 'longenough', 'longenough')).toEqual({
      currentPassword: ACCOUNT_COPY.currentPasswordRequired,
    });
  });
  it('keeps the policy, with its context, and the match rule', () => {
    expect(validatePasswordChange('oldpass', 'alice-rocks-99', 'alice-rocks-99', { username: 'alice' })).toEqual({
      password: 'Password must not contain your username',
    });
    expect(validatePasswordChange('oldpass', 'longenough', 'different')).toEqual({
      confirmPassword: 'Passwords do not match',
    });
  });
  it('rejects the current password as the new one, also before the confirm field matches', () => {
    expect(validatePasswordChange('longenough', 'longenough', 'longenough')).toEqual({
      password: ACCOUNT_COPY.newPasswordSame,
    });
    expect(validatePasswordChange('longenough', 'longenough', '')).toEqual({
      password: ACCOUNT_COPY.newPasswordSame,
      confirmPassword: 'Passwords do not match',
    });
  });
  it('reports a policy error before the same-password one', () => {
    expect(validatePasswordChange('short', 'short', 'short')).toEqual({
      password: 'Password must be at least 8 characters',
    });
  });
  it('passes', () => {
    expect(validatePasswordChange('oldpass', 'longenough', 'longenough')).toEqual({});
  });
});

describe('registerErrorField', () => {
  it.each([
    ['Username already taken', 'username'],
    ['Username must be 2-30 characters (letters, numbers, spaces, hyphens, underscores)', 'username'],
    ['Email address already in use', 'email'],
    ['Password must not contain your username', 'password'],
    ['That password is too common — please choose something harder to guess', 'password'],
    ['Maximum users reached', null],
  ])('%s -> %s', (msg, field) => {
    expect(registerErrorField(msg)).toBe(field);
  });
});

describe('displayNameError', () => {
  it('flags angle brackets and accepts ordinary names', () => {
    expect(displayNameError('a<b')).toBe('Names cannot contain < or >');
    expect(displayNameError('a>b')).toBe('Names cannot contain < or >');
    expect(displayNameError('Jane Doe')).toBeNull();
  });
});
