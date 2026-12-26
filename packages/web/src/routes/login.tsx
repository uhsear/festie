import React, { useEffect, useState } from 'react';
import { useNavigate, useSearch, Link } from '@tanstack/react-router';
import { useAuth } from '@festie/shared';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { AUTH_COPY, COPY, PROVIDER_COPY } from '@festie/shared/constants';
import { ACCOUNT_REACTIVATED_MESSAGE } from '@festie/shared/stores/authStore';
import { useToast } from '../lib/toastContext';
import { prefetchFestivalList, startSignedInHandoff } from '../hooks/useFestivalLoader';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import { AlertCircle, CheckCircle, Clock } from 'lucide-react';
import Button, { buttonClasses } from '../components/ui/Button';
import Input from '../components/ui/Input';
import AuthTabs from '../components/ui/AuthTabs';
import AuthLayout from '../components/auth/AuthLayout';
import AuthNotice from '../components/auth/AuthNotice';
import { linkClass } from '../components/auth/linkClass';
import ProviderButtons from '../components/auth/ProviderButtons';
import InviteBanner from '../components/auth/InviteBanner';
import { cn } from '../lib/utils';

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
    <AuthLayout heading={AUTH_COPY.signIn}>
      <InviteBanner />

      <AuthTabs active="login" />

      {showExpired && <AuthNotice role="status" sign={Clock} tone="wait" text={PROVIDER_COPY.signupExpired} />}
      {showReset && <AuthNotice role="status" sign={CheckCircle} tone="done" text={AUTH_COPY.passwordChanged} />}

      <ProviderButtons mode="signin" next={next} />

      <form
        className="mt-4 flex flex-col gap-4"
        onSubmit={handleSubmit}
        noValidate
        {...(isLoading ? { 'aria-busy': true } : {})}
      >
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

        {formError && <AuthNotice role="alert" aria-live="assertive" sign={AlertCircle} tone="failed" text={formError} />}

        <Button size="lg" fullWidth type="submit" isLoading={isLoading}>
          {isLoading ? COPY.auth.signingIn : AUTH_COPY.signIn}
        </Button>
      </form>

      <div className="mt-2 mb-4">
        <Link to="/forgot-password" className={cn(linkClass, 'inline-flex min-h-11 items-center text-sm font-semibold')}>
          {AUTH_COPY.forgotPasswordLink}
        </Link>
      </div>
      <Link to="/cards" className={buttonClasses({ variant: 'quiet', size: 'lg', fullWidth: true, className: 'text-center' })}>
        {AUTH_COPY.browseAsGuest}
      </Link>
    </AuthLayout>
  );
}
