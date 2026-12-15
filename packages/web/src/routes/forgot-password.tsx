import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { useAuth } from '@festie/shared';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { AUTH_COPY } from '@festie/shared/constants';
import AuthLayout from '../components/auth/AuthLayout';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import { CheckCircle } from 'lucide-react';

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
  const successHeadingRef = useRef<HTMLHeadingElement>(null);
  const retryEmail = useRef(false);

  // The submit button unmounts on success, so move focus to the new heading.
  // "Use a different email" unmounts its own button, so focus the email field again.
  useEffect(() => {
    if (submitted) {
      successHeadingRef.current?.focus();
    } else if (retryEmail.current) {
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
      : !/^\S+@\S+\.[a-zA-Z]{2,}$/.test(email)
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
      const msg = mapErrorToUserMessage(err, "We couldn't send the reset link right now. Please try again in a moment.");
      setServerError(msg);
      // The submit button was disabled while the request ran, so focus fell to the page.
      document.getElementById('forgot-email')?.focus();
    }
  };

  return (
    <AuthLayout subtitle={AUTH_COPY.resetTitle}>
      <div className="w-full max-w-[360px]">

        {expired && !submitted && (
          <div
            role="status"
            className="mb-4 p-3 bg-bg-card border border-border rounded-xl text-sm text-text-primary text-left"
          >
            {AUTH_COPY.resetLinkExpired}
          </div>
        )}

        {!submitted ? (
          // Form
          <form noValidate onSubmit={handleSubmit} className="space-y-4 text-left">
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
              helperText={AUTH_COPY.forgotUsernameHint}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-required="true"
            />

            {serverError && !emailError && (
              <div role="alert" className="p-3 bg-accent-coral/10 border border-accent-coral/30 rounded-xl text-sm text-[var(--color-text-danger)]">
                {serverError}
              </div>
            )}

            <Button type="submit" variant="primary" fullWidth isLoading={isLoading} disabled={isLoading}>
              {AUTH_COPY.sendResetLink}
            </Button>
          </form>
        ) : (
          // Success message
          <div
            className="bg-bg-card border border-border rounded-xl p-6 text-center space-y-4 dialog-enter"
          >
            <div className="flex justify-center">
              <CheckCircle className="w-12 h-12 text-accent-green" aria-hidden="true" />
            </div>

            <div>
              <h2 ref={successHeadingRef} tabIndex={-1} className="text-lg font-semibold text-text-primary mb-2 focus:outline-none">{AUTH_COPY.checkYourEmail}</h2>
              <p className="text-text-muted text-sm mb-4">{AUTH_COPY.forgotSent(email)}</p>
              <p className="text-text-muted text-xs">{AUTH_COPY.forgotSentHint}</p>
            </div>

            <Button variant="secondary" fullWidth onClick={() => {
                retryEmail.current = true;
                setSubmitted(false);
              }}>
              {AUTH_COPY.useDifferentEmail}
            </Button>
          </div>
        )}

        <p className="mt-4 text-center text-[length:var(--font-size-14)] text-text-muted">
          {AUTH_COPY.noEmailHint.split(AUTH_COPY.supportEmail).map((part, i) =>
            i === 0 ? (
              <React.Fragment key={i}>
                <span className="block">{part}</span>
                <a href={`mailto:${AUTH_COPY.supportEmail}`} className="flex min-h-11 items-center justify-center text-accent-aqua underline underline-offset-2 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua">
                  {AUTH_COPY.supportEmail}
                </a>
              </React.Fragment>
            ) : (
              <span key={i} className="block">{part.trimStart()}</span>
            ),
          )}
        </p>

        {/* Back to login */}
        <div className="mt-6 text-center">
          <Link to="/login" className="inline-flex items-center min-h-11 text-sm text-accent-aqua underline underline-offset-2 hover:text-[var(--color-accent-aqua-hover)] rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua">
            {AUTH_COPY.backToSignIn}
          </Link>
        </div>
      </div>
    </AuthLayout>
  );
}
