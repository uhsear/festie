import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { useAuth } from '@festie/shared';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { AUTH_COPY } from '@festie/shared/constants';
import { isValidEmail } from '@festie/shared/utils';
import AuthDone from '../components/auth/AuthDone';
import AuthLayout from '../components/auth/AuthLayout';
import AuthNotice from '../components/auth/AuthNotice';
import { linkClass } from '../components/auth/linkClass';
import Button, { buttonClasses } from '../components/ui/Button';
import Input from '../components/ui/Input';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import { cn } from '../lib/utils';
import { AlertCircle, Clock } from 'lucide-react';

export default function ForgotPasswordPage() {
  return (
    <RenderErrorBoundary name="forgot-password">
      <ForgotPasswordPageInner />
    </RenderErrorBoundary>
  );
}

function ForgotPasswordPageInner() {
  const { forgotPassword, isLoading } = useAuth();
  const { expired } = useSearch({ from: '/forgot-password' });

  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [serverError, setServerError] = useState('');
  const retryEmail = useRef(false);
  // Mount the expired notice after first paint: a live region present at load is not announced.
  const [showExpired, setShowExpired] = useState(false);
  useEffect(() => setShowExpired(!!expired), [expired]);

  // "Use a different email" unmounts its own button, so focus the email field again.
  useEffect(() => {
    if (!submitted && retryEmail.current) {
      retryEmail.current = false;
      const field = document.getElementById('forgot-email') as HTMLInputElement | null;
      field?.focus();
      field?.select();
    }
  }, [submitted]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setEmail(e.target.value);
    if (emailError) {
      setEmailError('');
    }
  };

  const validate = () => {
    const message = !email
      ? AUTH_COPY.forgotEmailRequired
      : !isValidEmail(email)
        ? AUTH_COPY.forgotEmailInvalid
        : '';
    if (!message) return true;
    setEmailError(message);
    document.getElementById('forgot-email')?.focus();
    return false;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    setServerError('');
    if (!validate()) return;

    try {
      await forgotPassword({ email });
      setSubmitted(true);
    } catch (err) {
      // Read the thrown error, not the hook's `error`, which is still the value
      // from before the request failed.
      const msg = mapErrorToUserMessage(err, AUTH_COPY.forgotFailed);
      setServerError(msg);
      // Return focus to the field so the error is read in context.
      document.getElementById('forgot-email')?.focus();
    }
  };

  if (submitted) {
    return (
      <AuthDone picture="done" title={AUTH_COPY.checkYourEmail} line={`${AUTH_COPY.forgotSent(email)} ${AUTH_COPY.forgotSentHint}`}>
        <Link to="/login" className={buttonClasses({ size: 'lg' })}>
          {AUTH_COPY.backToSignIn}
        </Link>
        <Button
          variant="secondary"
          size="lg"
          onClick={() => {
            retryEmail.current = true;
            setSubmitted(false);
          }}
        >
          {AUTH_COPY.useDifferentEmail}
        </Button>
      </AuthDone>
    );
  }

  return (
    <AuthLayout subtitle={AUTH_COPY.resetTitle} line={AUTH_COPY.forgotUsernameHint}>
      {showExpired && <AuthNotice role="status" sign={Clock} tone="wait" text={AUTH_COPY.resetLinkExpired} className="mb-4" />}

      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Input
          id="forgot-email"
          label={AUTH_COPY.emailLabel}
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={handleChange}
          error={emailError}
          placeholder="you@example.com"
          readOnly={isLoading}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-required="true"
        />

        {serverError && !emailError && <AuthNotice role="alert" sign={AlertCircle} tone="failed" text={serverError} />}

        <Button type="submit" size="lg" fullWidth isLoading={isLoading}>
          {AUTH_COPY.sendResetLink}
        </Button>
      </form>

      <Link to="/login" className={buttonClasses({ variant: 'quiet', size: 'lg', fullWidth: true, className: 'mt-4 text-center' })}>
        {AUTH_COPY.backToSignIn}
      </Link>

      <p className="mt-4 flex flex-wrap items-center gap-x-1 text-sm text-text-secondary">
        {AUTH_COPY.noEmailHint}
        <a href={`mailto:${AUTH_COPY.supportEmail}`} className={cn(linkClass, 'inline-flex min-h-11 items-center')}>
          {AUTH_COPY.supportEmail}
        </a>
      </p>
    </AuthLayout>
  );
}
