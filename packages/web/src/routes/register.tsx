import React, { useState } from 'react';
import { useNavigate, useSearch, Link } from '@tanstack/react-router';
import { useAuth } from '@festie/shared';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { AUTH_COPY, COPY } from '@festie/shared/constants';
import {
  firstInvalidField,
  registerErrorField,
  usernameError,
  validateRegister,
  type RegisterErrors,
  type RegisterField,
} from '@festie/shared/utils';
import { useToast } from '../lib/toastContext';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import AuthTabs from '../components/ui/AuthTabs';
import AuthLayout from '../components/auth/AuthLayout';
import DobTermsFields from '../components/auth/DobTermsFields';
import { linkClass } from '../components/auth/linkClass';
import ProviderButtons from '../components/auth/ProviderButtons';
import InviteBanner from '../components/auth/InviteBanner';
import PasswordStrengthMeter from '../components/auth/PasswordStrengthMeter';
import { cn } from '../lib/utils';
import { prefetchFestivalList, readSignupRef, startSignedInHandoff } from '../hooks/useFestivalLoader';

export default function RegisterPage() {
  return (
    <RenderErrorBoundary name="register">
      <RegisterPageInner />
    </RenderErrorBoundary>
  );
}

const FIELD_IDS: Record<RegisterField, string> = {
  username: 'register-username',
  password: 'register-password',
  dateOfBirth: 'register-dob',
  email: 'register-email',
  tosAccepted: 'authTos',
};

// Screen order; the first invalid field in this order takes focus.
const FIELD_ORDER: RegisterField[] = ['username', 'email', 'password', 'dateOfBirth', 'tosAccepted'];

function RegisterPageInner() {
  const navigate = useNavigate();
  const { next } = useSearch({ from: '/register' });
  const { register, isLoading } = useAuth();
  const { toast } = useToast();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [tosAccepted, setTosAccepted] = useState(false);
  const [errors, setErrors] = useState<RegisterErrors>({});
  const [formError, setFormError] = useState('');

  // Clears one field's error as soon as the user edits it.
  const clearError = (field: RegisterField) => setErrors((prev) => ({ ...prev, [field]: undefined }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const found = validateRegister({ username, password, email, dateOfBirth, tosAccepted });
    setErrors(found);
    const first = firstInvalidField(found, FIELD_ORDER);
    if (first) {
      document.getElementById(FIELD_IDS[first])?.focus();
      return;
    }

    try {
      const { emailVerificationSent } = await register({
        username,
        password,
        dateOfBirth,
        tosAccepted,
        email: email.trim(),
        ref: readSignupRef(),
      });
      // The festival and crews load while the next route loads, not after it renders.
      startSignedInHandoff();
      toast(
        emailVerificationSent
          ? `${AUTH_COPY.accountCreated}. ${AUTH_COPY.checkEmailToConfirm(email)}`
          : AUTH_COPY.accountCreated,
        'success',
        emailVerificationSent ? 6000 : undefined,
      );
      await (next ? navigate({ href: next }) : navigate({ to: '/cards' }));
    } catch (err) {
      // Read the thrown error, not the hook's `error`: that value comes from the
      // render before the request failed, so it is still null here.
      const msg = mapErrorToUserMessage(err, AUTH_COPY.createFailed);
      const field = registerErrorField(msg);
      if (field) {
        setErrors((prev) => ({ ...prev, [field]: msg }));
        document.getElementById(FIELD_IDS[field])?.focus();
      } else {
        setFormError(msg);
        document.getElementById(FIELD_IDS.username)?.focus();
      }
    }
  };

  return (
    <AuthLayout phoneSample heading={AUTH_COPY.createAccount}>
      <InviteBanner />

      <AuthTabs active="register" />

      <form
        className="w-full max-w-[360px] relative z-[1] text-left"
        onSubmit={handleSubmit}
        noValidate
        {...(isLoading ? { 'aria-busy': true } : {})}
      >
        {formError && (
          <div
            className="text-[var(--color-text-danger)] text-[length:var(--font-size-14)] mb-3"
            role="alert"
            aria-live="assertive"
          >
            {formError}
          </div>
        )}

        <div className="mb-3">
          <Input
            id={FIELD_IDS.username}
            label={AUTH_COPY.usernameLabel}
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-required="true"
            maxLength={30}
            // A new account with no remembered festival waits on the festival list after sign-up, so ask for it
            // as soon as the visitor starts typing. Doing it on load would put a request ahead of the load event.
            onFocus={prefetchFestivalList}
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
              clearError('username');
            }}
            readOnly={isLoading}
            error={errors.username}
            keepHelper
            helperText={AUTH_COPY.usernameHint}
            onBlur={() => {
              if (username) setErrors((prev) => ({ ...prev, username: usernameError(username) ?? undefined }));
            }}
          />
        </div>

        <div className="mb-3">
          <Input
            id={FIELD_IDS.email}
            label={AUTH_COPY.emailLabel}
            type="email"
            keepHelper
            helperText={AUTH_COPY.emailHint}
            name="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-required="true"
            maxLength={254}
            onFocus={prefetchFestivalList}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              clearError('email');
            }}
            readOnly={isLoading}
            error={errors.email}
          />
        </div>

        <div className="mb-3">
          <Input
            id={FIELD_IDS.password}
            label={AUTH_COPY.passwordLabel}
            isPassword
            name="password"
            autoComplete="new-password"
            aria-required="true"
            onFocus={prefetchFestivalList}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              clearError('password');
            }}
            readOnly={isLoading}
            error={errors.password}
            keepHelper
            helperText={AUTH_COPY.passwordHint}
          />
          <PasswordStrengthMeter password={password} username={username} email={email} />
        </div>

        <DobTermsFields
          dobId={FIELD_IDS.dateOfBirth}
          dateOfBirth={dateOfBirth}
          onDateOfBirthChange={(value) => {
            setDateOfBirth(value);
            clearError('dateOfBirth');
          }}
          tosAccepted={tosAccepted}
          onTosChange={(checked) => {
            setTosAccepted(checked);
            clearError('tosAccepted');
          }}
          errors={errors}
          disabled={isLoading}
        />

        <Button variant="primary" fullWidth type="submit" isLoading={isLoading}>
          {isLoading ? COPY.auth.creatingAccount : AUTH_COPY.createAccount}
        </Button>

        <ProviderButtons mode="signin" next={next} />

        <div className="mt-3 flex flex-col items-center">
          <Link to="/cards" className={cn(linkClass, 'inline-flex items-center min-h-11 text-[length:var(--font-size-14)]')}>
            {AUTH_COPY.browseAsGuest}
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}
