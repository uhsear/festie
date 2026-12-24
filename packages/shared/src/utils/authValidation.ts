import { ACCOUNT_COPY } from '../constants/accountSettings';
import { AUTH_COPY } from '../constants/authCopy';
import { passwordPolicyError } from './passwordPolicy';

// Source of truth: lib/helpers/validation.ts (backend username rule).
const USERNAME_RE = /^[a-zA-Z0-9_-]+( [a-zA-Z0-9_-]+)*$/;

/** Client-side copy of the server username rule. Returns an error message or null. */
export function usernameError(value: string): string | null {
  const v = value.trim();
  return v.length >= 2 && v.length <= 30 && USERNAME_RE.test(v) ? null : AUTH_COPY.usernameInvalid;
}

// Mirrors noMarkup/noMarkupMsg in lib/schemas/account.ts (the server rule for names).
/** Client-side copy of the server display-name markup rule. Returns an error message or null. */
export function displayNameError(value: string): string | null {
  return /[<>]/.test(value) ? 'Names cannot contain < or >' : null;
}

/** UX-only new-password check; the server still applies the full policy. */
export function validateNewPassword(
  password: string,
  confirm: string,
  ctx?: { username?: string | null; email?: string | null },
): { password?: string; confirmPassword?: string } {
  const errors: { password?: string; confirmPassword?: string } = {};
  const policyError = passwordPolicyError(password, ctx);
  if (policyError) errors.password = policyError;
  else if (password !== confirm) errors.confirmPassword = 'Passwords do not match';
  return errors;
}

/** UX-only change-password check: validateNewPassword, plus the current password is required and must differ. */
export function validatePasswordChange(
  current: string,
  next: string,
  confirm: string,
  ctx?: { username?: string | null; email?: string | null },
): { currentPassword?: string; password?: string; confirmPassword?: string } {
  const errors: { currentPassword?: string; password?: string; confirmPassword?: string } = validateNewPassword(next, confirm, ctx);
  if (!current) errors.currentPassword = ACCOUNT_COPY.currentPasswordRequired;
  if (!errors.password && next === current) errors.password = ACCOUNT_COPY.newPasswordSame;
  return errors;
}

/** Which register field a server error message belongs to, or null for a form-level error. */
export function registerErrorField(message: string): 'username' | 'email' | 'password' | null {
  if (message.startsWith('Username')) return 'username';
  if (message.startsWith('Email')) return 'email';
  if (/password/i.test(message)) return 'password';
  return null;
}
