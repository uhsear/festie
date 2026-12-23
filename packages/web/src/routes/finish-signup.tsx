import React, { useEffect, useState } from 'react';
import { useNavigate, useLocation, Link } from '@tanstack/react-router';
import { useAuth } from '@festie/shared';
import { isApiClientError, mapErrorToUserMessage } from '@festie/shared/services/api';
import { AUTH_COPY, PROVIDER_COPY } from '@festie/shared/constants';
import { DISCORD_COPY } from '@festie/shared/constants/discordCopy';
import { registerErrorField, safeReturnPath, usernameError, validateSignupBasics } from '@festie/shared/utils';
import type { ProviderSignupPayload } from '@festie/shared/types';
import { useToast } from '../lib/toastContext';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import AuthLayout from '../components/auth/AuthLayout';
import DobTermsFields from '../components/auth/DobTermsFields';
import { linkClass } from '../components/auth/linkClass';
import DiscordConsentDialog from '../components/account/DiscordConsentDialog';
import InviteBanner from '../components/auth/InviteBanner';
import { readSignupRef, startSignedInHandoff } from '../hooks/useFestivalLoader';
import { cn } from '../lib/utils';

type FieldName = 'username' | 'dateOfBirth' | 'tosAccepted';
type Errors = Partial<Record<FieldName, string>>;

const FIELD_IDS: Record<FieldName, string> = {
  username: 'finish-username',
  dateOfBirth: 'finish-dob',
  tosAccepted: 'authTos',
};
const FIELD_ORDER: FieldName[] = ['username', 'dateOfBirth', 'tosAccepted'];

export default function FinishSignupPage() {
  return (
    <RenderErrorBoundary name="finish-signup">
      <FinishSignupInner />
    </RenderErrorBoundary>
  );
}

function FinishSignupInner() {
  const navigate = useNavigate();
  const state = useLocation().state as (Partial<ProviderSignupPayload> & { next?: unknown; provider?: unknown }) | undefined;
  const payload = state?.signupToken ? (state as ProviderSignupPayload) : null;
  // Login's `next` (an invite or join link) rides along in router state; checked again like the search param.
  const next = safeReturnPath(state?.next) ?? undefined;

  useEffect(() => {
    // A reload or back-button visit loses the router state; say why before leaving.
    if (!payload) {
      void navigate({ to: '/login', search: { expired: true }, replace: true });
    }
  }, [payload, navigate]);

  if (!payload) return null;
  return <FinishForm payload={payload} next={next} discord={state?.provider === 'discord'} />;
}

function FinishForm({ payload, next, discord }: { payload: ProviderSignupPayload; next?: string; discord: boolean }) {
  const navigate = useNavigate();
  const { completeProviderSignup } = useAuth();
  const { toast } = useToast();
  // The store action does not set isLoading, so track the request here.
  const [isLoading, setIsLoading] = useState(false);

  const [username, setUsername] = useState(payload.suggestedUsername);
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [tosAccepted, setTosAccepted] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState('');
  const [expired, setExpired] = useState(false);
  // After a Discord sign-up the account exists, so ask about sharing picks before moving on.
  const [consentTo, setConsentTo] = useState<string | null>(null);

  const clearError = (field: FieldName) => setErrors((prev) => ({ ...prev, [field]: undefined }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const found: Errors = validateSignupBasics({ username, dateOfBirth, tosAccepted });
    setErrors(found);
    const first = FIELD_ORDER.find((k) => found[k]);
    if (first) {
      document.getElementById(FIELD_IDS[first])?.focus();
      return;
    }

    setIsLoading(true);
    try {
      const { emailVerificationSent } = await completeProviderSignup({
        signupToken: payload.signupToken,
        username: username.trim(),
        dateOfBirth,
        tosAccepted: true,
        ref: readSignupRef(),
      });
      startSignedInHandoff();
      const sent = emailVerificationSent && payload.email;
      toast(
        sent ? `${AUTH_COPY.accountCreated}. ${AUTH_COPY.checkEmailToConfirm(payload.email!)}` : AUTH_COPY.accountCreated,
        'success',
        sent ? 6000 : undefined,
      );
      if (discord) {
        setConsentTo(next ?? '/cards');
        return;
      }
      await (next ? navigate({ href: next }) : navigate({ to: '/cards' }));
    } catch (err) {
      if (isApiClientError(err) && err.code === 'SIGNUP_EXPIRED') {
        setExpired(true);
        setFormError(PROVIDER_COPY.signupExpired);
        // The submit button is disabled from here on, so hand focus to the way out.
        requestAnimationFrame(() => document.getElementById('finish-expired-link')?.focus());
        return;
      }
      const msg = mapErrorToUserMessage(err, AUTH_COPY.createFailed);
      if (registerErrorField(msg) === 'username') {
        setErrors((prev) => ({ ...prev, username: msg }));
        document.getElementById(FIELD_IDS.username)?.focus();
      } else {
        setFormError(msg);
        // Refocus the username field so the error is read in context.
        requestAnimationFrame(() => document.getElementById(FIELD_IDS.username)?.focus());
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthLayout subtitle={PROVIDER_COPY.finishTitle}>
      <InviteBanner />
      <p className="w-full max-w-[360px] mb-4 text-left text-text-secondary text-[length:var(--font-size-14)] relative z-[1]">
        {PROVIDER_COPY.finishBody}
      </p>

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
        {expired && (
          <Link id="finish-expired-link" to="/login" className={cn(linkClass, 'mb-3 inline-flex min-h-11 items-center text-[length:var(--font-size-14)]')}>
            {AUTH_COPY.backToSignIn}
          </Link>
        )}

        <div className="mb-3">
          <Input
            id="finish-email"
            label={AUTH_COPY.emailLabel}
            // Discord sends no email when it is unverified or absent; "Hidden by Apple" would be wrong there.
            value={payload.email ?? (discord ? '' : PROVIDER_COPY.privateRelay)}
            readOnly
            helperText={payload.email ? DISCORD_COPY.finishEmailNotice : discord ? DISCORD_COPY.finishNoEmail : undefined}
            className="bg-bg-secondary text-text-muted"
          />
        </div>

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
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
              clearError('username');
            }}
            readOnly={isLoading || expired}
            error={errors.username}
            keepHelper
            helperText={AUTH_COPY.usernameHint}
            onBlur={() => {
              if (username) setErrors((prev) => ({ ...prev, username: usernameError(username.trim()) ?? undefined }));
            }}
          />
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
          disabled={isLoading || expired}
        />

        <Button variant="primary" fullWidth type="submit" disabled={expired} isLoading={isLoading}>
          {PROVIDER_COPY.finishButton}
        </Button>

        <div className="mt-3 flex flex-col items-center">
          <Link to="/login" className={cn(linkClass, 'inline-flex items-center min-h-11 text-[length:var(--font-size-14)]')}>
            {AUTH_COPY.cancel}
          </Link>
        </div>
      </form>
      {consentTo !== null && <DiscordConsentDialog open onDone={() => void navigate({ href: consentTo })} />}
    </AuthLayout>
  );
}
