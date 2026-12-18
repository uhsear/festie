import React, { useEffect, useState } from 'react';
import { useNavigate, useSearch, Link } from '@tanstack/react-router';
import { useAuth } from '@festie/shared';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { AUTH_COPY, COPY, PROVIDER_COPY } from '@festie/shared/constants';
import { ACCOUNT_REACTIVATED_MESSAGE } from '@festie/shared/stores/authStore';
import { useToast } from '../lib/toastContext';
import { prefetchFestivalList, startSignedInHandoff } from '../hooks/useFestivalLoader';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import AuthTabs from '../components/ui/AuthTabs';
import AuthLayout from '../components/auth/AuthLayout';
import ProviderButtons from '../components/auth/ProviderButtons';
import InviteBanner from '../components/auth/InviteBanner';
import { cn } from '../lib/utils';

const authLinkClass = cn(
  'text-[length:var(--font-size-14)] text-accent-aqua underline underline-offset-2',
  'hover:text-[var(--color-accent-aqua-hover)]',
  'inline-flex items-center min-h-11 px-0 py-2.5',
  'rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
);

export default function LoginPage() {
  return (
    <RenderErrorBoundary name="login">
      <LoginPageInner />
    </RenderErrorBoundary>
  );
}

function LoginPageInner() {
  const navigate = useNavigate();
  const { next, reset, expired } = useSearch({ from: '/login' });
  const { login, isLoading } = useAuth();
  const { toast } = useToast();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [usernameErr, setUsernameErr] = useState('');
  const [passwordErr, setPasswordErr] = useState('');
  const [formError, setFormError] = useState('');
  // Mount the notice after first paint (a live region present at load is not announced), then drop ?reset so reloads and tab switches stay clean.
  const [showReset, setShowReset] = useState(false);
  useEffect(() => {
    if (!reset) return;
    setShowReset(true);
    void navigate({ to: '/login', search: (prev) => ({ ...prev, reset: undefined }), replace: true });
  }, [reset, navigate]);
  const [showExpired, setShowExpired] = useState(false);
  useEffect(() => {
    if (!expired) return;
    setShowExpired(true);
    void navigate({ to: '/login', search: (prev) => ({ ...prev, expired: undefined }), replace: true });
  }, [expired, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setUsernameErr('');
    setPasswordErr('');

    if (!username) setUsernameErr(AUTH_COPY.loginIdentifierRequired);
    if (!password) setPasswordErr(AUTH_COPY.loginPasswordRequired);
    if (!username || !password) {
      document.getElementById(username ? 'login-password' : 'login-identifier')?.focus();
      return;
    }

    try {
      const result = await login({ username, password });
      if (result?.reactivated) toast(ACCOUNT_REACTIVATED_MESSAGE, 'success');
      // The festival and crews load while the next route loads, not after it renders.
      startSignedInHandoff();
      await (next ? navigate({ href: next }) : navigate({ to: '/cards' }));
    } catch (err) {
      // Read the thrown error, not the hook's `error`: that value comes from the
      // render before the request failed, so it is still null here.
      setFormError(mapErrorToUserMessage(err, AUTH_COPY.loginFailed));
      // Return focus to the field so the error is read in context.
      document.getElementById('login-password')?.focus();
    }
  };

  return (
    <AuthLayout phoneSample heading={AUTH_COPY.signIn}>
      <InviteBanner />

      <AuthTabs active="login" />

      {showExpired && (
        <div
          role="status"
          className="w-full max-w-[360px] mb-4 p-3 rounded-xl border border-accent-amber/30 bg-accent-amber/10 text-sm text-text-primary relative z-[1]"
        >
          {PROVIDER_COPY.signupExpired}
        </div>
      )}

      {showReset && (
        <div
          role="status"
          className="w-full max-w-[360px] mb-4 p-3 rounded-xl border border-accent-green/30 bg-accent-green/10 text-sm text-text-primary relative z-[1]"
        >
          {AUTH_COPY.passwordChanged}
        </div>
      )}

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
            id="login-identifier"
            label={AUTH_COPY.loginIdentifierLabel}
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-required="true"
            maxLength={254}
            // A visitor with no remembered festival waits on the festival list after sign-in, so ask for it as
            // soon as they start typing. Doing it on load would put a request ahead of the load event.
            onFocus={prefetchFestivalList}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            readOnly={isLoading}
            error={usernameErr}
          />
        </div>

        <div className="mb-3">
          <Input
            id="login-password"
            label={AUTH_COPY.passwordLabel}
            isPassword
            name="password"
            autoComplete="current-password"
            aria-required="true"
            onFocus={prefetchFestivalList}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            readOnly={isLoading}
            error={passwordErr}
          />
        </div>

        <Button variant="primary" fullWidth type="submit" isLoading={isLoading}>
          {isLoading ? COPY.auth.signingIn : AUTH_COPY.signIn}
        </Button>

        <ProviderButtons mode="signin" next={next} />

        <div className="mt-3 flex flex-col items-center">
          <Link to="/forgot-password" className={authLinkClass}>
            {AUTH_COPY.forgotPasswordLink}
          </Link>
          <Link to="/cards" className={authLinkClass}>
            {AUTH_COPY.browseAsGuest}
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}
