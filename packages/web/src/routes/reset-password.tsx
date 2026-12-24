import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useAuthStore } from '@festie/shared';
import { isResetLinkExpired, mapErrorToUserMessage } from '@festie/shared/services/api';
import { AUTH_COPY } from '@festie/shared/constants';
import { validateNewPassword } from '@festie/shared/utils';
import PasswordStrengthMeter from '../components/auth/PasswordStrengthMeter';
import AuthLayout from '../components/auth/AuthLayout';
import Button, { buttonClasses } from '../components/ui/Button';
import Input from '../components/ui/Input';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';

export default function ResetPasswordPage() {
  return (
    <RenderErrorBoundary name="reset-password">
      <ResetPasswordPageInner />
    </RenderErrorBoundary>
  );
}

function ResetPasswordPageInner() {
  const navigate = useNavigate();
  const { token } = useSearch({ from: '/reset-password' });

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [confirmError, setConfirmError] = useState('');
  const [busy, setBusy] = useState(false);
  const [expired, setExpired] = useState(false);
  const deadRef = useRef<HTMLParagraphElement>(null);
  const dead = !token || expired;

  // The form unmounts (or never mounts) in the dead state, so move focus to the explanation.
  useEffect(() => {
    if (dead) deadRef.current?.focus();
  }, [dead]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    const found = validateNewPassword(password, confirmPassword);
    setPasswordError(found.password ?? '');
    setConfirmError(found.confirmPassword ?? '');
    if (found.password || found.confirmPassword) {
      document.getElementById(found.password ? 'reset-new-password' : 'reset-confirm-password')?.focus();
      return;
    }

    setBusy(true);
    try {
      await useAuthStore.getState().resetPassword({ token, newPassword: password, confirmPassword });
      await navigate({ to: '/login', search: { reset: true }, replace: true });
    } catch (err) {
      if (isResetLinkExpired(err)) setExpired(true);
      else {
        setPasswordError(mapErrorToUserMessage(err, AUTH_COPY.resetFailed));
        // The field is read-only while busy, not disabled, so it can take focus straight away.
        document.getElementById('reset-new-password')?.focus();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout subtitle={dead ? AUTH_COPY.expiredTitle : AUTH_COPY.newPasswordTitle}>
      <div className="w-full max-w-[360px]">

        {dead ? (
          <div className="bg-bg-card border border-border rounded-xl p-6 text-center space-y-4">
            <p ref={deadRef} tabIndex={-1} data-focus-sink className="text-text-secondary text-sm">
              {AUTH_COPY.expiredBody}
            </p>
            <Link
              to="/forgot-password"
              className={buttonClasses({ fullWidth: true })}
            >
              {AUTH_COPY.sendNewLink}
            </Link>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            noValidate
            className="space-y-4 text-left"
          >
            <Input
              id="reset-new-password"
              label={AUTH_COPY.newPasswordLabel}
              isPassword
              autoComplete="new-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setPasswordError('');
              }}
              error={passwordError}
              keepHelper
              helperText={AUTH_COPY.passwordHint}
              readOnly={busy}
            />
            <PasswordStrengthMeter password={password} />
            <Input
              id="reset-confirm-password"
              label={AUTH_COPY.confirmNewPasswordLabel}
              isPassword
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                setConfirmError('');
              }}
              error={confirmError}
              readOnly={busy}
            />
            <Button type="submit" variant="primary" fullWidth isLoading={busy}>
              {AUTH_COPY.resetPasswordButton}
            </Button>
          </form>
        )}

        <div className="mt-6 text-center">
          <Link to="/login" className="inline-flex items-center min-h-11 text-sm text-accent-aqua underline underline-offset-2 hover:text-[var(--color-accent-aqua-hover)] rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua">
            {AUTH_COPY.backToSignIn}
          </Link>
        </div>
      </div>
    </AuthLayout>
  );
}
