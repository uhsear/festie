import { AUTH_COPY } from '../constants/authCopy';
import { isValidEmail } from './email';
import { usernameError } from './authValidation';
import { passwordPolicyError } from './passwordPolicy';

export interface RegisterFields {
  username: string;
  email: string;
  password: string;
  /** 'YYYY-MM-DD', or '' when not picked */
  dateOfBirth: string;
  tosAccepted: boolean;
}
export type RegisterField = keyof RegisterFields;
export type RegisterErrors = Partial<Record<RegisterField, string>>;

export const REGISTER_COPY = {
  usernameRequired: 'Username is required',
  emailInvalid: 'Please enter a valid email address',
  dobRequired: 'Date of birth is required',
  dobYear: 'Enter your full birth year, for example 1990',
  under18: 'You must be at least 18 to use Festie',
  tosRequired: 'Accept the Terms of Service and Privacy Policy to continue',
} as const;

// UX-only 18+ guard; the backend Zod schema is the real gate.
export function isAtLeast18(isoDate: string, now: Date = new Date()): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return false;
  const eighteenth = (Number(m[1]) + 18) * 10000 + Number(m[2]) * 100 + Number(m[3]);
  return eighteenth <= now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
}

export type SignupBasics = Pick<RegisterFields, 'username' | 'dateOfBirth' | 'tosAccepted'>;

/** The rules every sign-up shares, with or without an email and password. */
export function validateSignupBasics(f: SignupBasics, now: Date = new Date()): Partial<Record<keyof SignupBasics, string>> {
  const errors: Partial<Record<keyof SignupBasics, string>> = {};
  const username = f.username.trim();
  const usernameMessage = username ? usernameError(username) : REGISTER_COPY.usernameRequired;
  if (usernameMessage) errors.username = usernameMessage;
  if (!f.dateOfBirth) errors.dateOfBirth = REGISTER_COPY.dobRequired;
  // A date field turns a typed "90" into year 0090; the server also refuses years before 1900.
  else if (Number(f.dateOfBirth.slice(0, 4)) < 1900) errors.dateOfBirth = REGISTER_COPY.dobYear;
  else if (!isAtLeast18(f.dateOfBirth, now)) errors.dateOfBirth = REGISTER_COPY.under18;
  if (!f.tosAccepted) errors.tosAccepted = REGISTER_COPY.tosRequired;
  return errors;
}

/** Collects every field error at once so the user can fix the form in one pass. */
export function validateRegister(f: RegisterFields, now: Date = new Date()): RegisterErrors {
  const errors: RegisterErrors = validateSignupBasics(f, now);
  const username = f.username.trim();
  const email = f.email.trim();
  if (!email) errors.email = AUTH_COPY.emailRequired;
  else if (!isValidEmail(email)) errors.email = REGISTER_COPY.emailInvalid;
  const passwordMessage = passwordPolicyError(f.password, { username, email });
  if (passwordMessage) errors.password = passwordMessage;
  return errors;
}

export function firstInvalidField(errors: RegisterErrors, order: readonly RegisterField[]): RegisterField | undefined {
  return order.find((k) => errors[k]);
}
