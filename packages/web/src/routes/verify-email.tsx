import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { useAuthStore } from '@festie/shared';
import { verifyEmailFailure } from '@festie/shared/services/api';
import { AUTH_COPY } from '@festie/shared/constants';
import AuthLayout from '../components/auth/AuthLayout';
import Button, { buttonClasses } from '../components/ui/Button';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';

type Outcome = { kind: 'done'; moved: boolean } | { kind: 'dead'; message?: string } | null;

export default function VerifyEmailPage() {
  return (
    <RenderErrorBoundary name="verify-email">
      <VerifyEmailPageInner />
    </RenderErrorBoundary>
  );
}

function VerifyEmailPageInner() {
  const { token } = useSearch({ from: '/verify-email' });
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [error, setError] = useState('');
  const outcomeRef = useRef<HTMLParagraphElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);

  // The Confirm button unmounts with the card, and a no-token page has nothing else to announce it,
  // so move focus to the outcome text (the h1 already carries the state title).
  useEffect(() => {
    if (outcome || !token) outcomeRef.current?.focus();
  }, [outcome, token]);

  // A network error leaves focus nowhere useful; bring the alert into view for keyboard and screen reader users.
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  const confirm = async () => {
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      const { sessionsRevoked } = await useAuthStore.getState().verifyEmail(token);
      setOutcome({ kind: 'done', moved: sessionsRevoked });
    } catch (err) {
      const failure = verifyEmailFailure(err, AUTH_COPY.verifyFailed);
      if (failure.dead) setOutcome({ kind: 'dead', message: failure.message });
      else setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  let title: string = AUTH_COPY.verifyEmailTitle;
  let card: React.ReactNode;
  if (!token || outcome?.kind === 'dead') {
    title = outcome?.kind === 'dead' && outcome.message ? AUTH_COPY.verifyEmailTakenTitle : AUTH_COPY.verifyEmailExpiredTitle;
    const signedIn = Boolean(useAuthStore.getState().user);
    card = (
      <div className="bg-bg-card border border-border rounded-xl p-6 text-center space-y-4">
        <p ref={outcomeRef} tabIndex={-1} data-focus-sink className="text-text-secondary text-sm">
          {(outcome?.kind === 'dead' && outcome.message) || AUTH_COPY.verifyEmailExpiredBody}
        </p>
        <Link to={signedIn ? '/' : '/login'} className={buttonClasses({ fullWidth: true })}>
          {signedIn ? AUTH_COPY.openFestie : AUTH_COPY.backToSignIn}
        </Link>
      </div>
    );
  } else if (outcome?.kind === 'done') {
    title = outcome.moved ? AUTH_COPY.verifyEmailMovedTitle : AUTH_COPY.verifyEmailDone;
    card = (
      <div className="bg-bg-card border border-border rounded-xl p-6 text-center space-y-4">
        <p ref={outcomeRef} tabIndex={-1} data-focus-sink className="text-text-secondary text-sm">
          {outcome.moved ? AUTH_COPY.verifyEmailMovedBody : AUTH_COPY.verifyEmailDoneBody}
        </p>
        <Link to={outcome.moved ? '/login' : '/'} className={buttonClasses({ fullWidth: true })}>
          {outcome.moved ? AUTH_COPY.backToSignIn : AUTH_COPY.openFestie}
        </Link>
      </div>
    );
  } else {
    card = (
      <div className="bg-bg-card border border-border rounded-xl p-6 text-center space-y-4">
        <p className="text-text-secondary text-sm">{AUTH_COPY.verifyEmailBody}</p>
        {error && (
          <p ref={errorRef} tabIndex={-1} data-focus-sink role="alert" className="text-sm text-[var(--color-text-danger)]">
            {error}
          </p>
        )}
        <Button type="button" variant="primary" fullWidth isLoading={busy} onClick={confirm}>
          {AUTH_COPY.verifyEmailButton}
        </Button>
      </div>
    );
  }

  return (
    <AuthLayout subtitle={title}>
      <div className="w-full max-w-[360px]">{card}</div>
    </AuthLayout>
  );
}
