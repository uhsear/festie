import React, { useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useAuthStore } from '@festie/shared';
import { isResetLinkExpired, mapErrorToUserMessage } from '@festie/shared/services/api';
import { AUTH_COPY } from '@festie/shared/constants';
import { validateNewPassword } from '@festie/shared/utils';
import PasswordStrengthMeter from '../components/auth/PasswordStrengthMeter';
import AuthDone from '../components/auth/AuthDone';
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

  if (!token || expired) {
    return (
      <AuthDone picture="notFound" title={expired ? AUTH_COPY.expiredTitle : AUTH_COPY.brokenLinkTitle} line={AUTH_COPY.expiredBody}>
        <Link to="/forgot-password" className={buttonClasses({ size: 'lg' })}>
          {AUTH_COPY.sendNewLink}
        </Link>
        <Link to="/login" className={buttonClasses({ variant: 'secondary', size: 'lg' })}>
          {AUTH_COPY.backToSignIn}
        </Link>
      </AuthDone>
    );
  }

  return (
    <AuthLayout subtitle={AUTH_COPY.newPasswordTitle} line={AUTH_COPY.newPasswordIntro}>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <div>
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
        </div>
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
        <Button type="submit" size="lg" fullWidth isLoading={busy}>
          {AUTH_COPY.resetPasswordButton}
        </Button>
      </form>

      <Link to="/login" className={buttonClasses({ variant: 'quiet', size: 'lg', fullWidth: true, className: 'mt-4 text-center' })}>
        {AUTH_COPY.backToSignIn}
      </Link>
    </AuthLayout>
  );
}
