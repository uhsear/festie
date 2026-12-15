import { useState } from 'react';
import { AlertCircle, MailWarning, X } from 'lucide-react';
import { useAuthStore } from '@festie/shared';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { ACCOUNT_COPY as COPY } from '@festie/shared/constants';
import { shouldShowVerifyEmailBanner } from '@festie/shared/utils';
import Button from '../ui/Button';

/** Persistent, dismissible nudge for a signed-in user whose email is not confirmed yet. Blocks nothing. */
export default function VerifyEmailBanner() {
  const user = useAuthStore((s) => s.user);
  const resendVerification = useAuthStore((s) => s.resendVerification);
  const dismissed = useUIStore((s) => s.verifyBannerDismissed);
  const dismiss = useUIStore((s) => s.dismissVerifyBanner);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  if (!shouldShowVerifyEmailBanner(user, dismissed) || !user?.email) return null;

  const resend = async () => {
    setBusy(true);
    setError('');
    try {
      await resendVerification();
      setSent(true);
    } catch (err) {
      setError(mapErrorToUserMessage(err, COPY.emailSendFailed));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="region"
      aria-label={COPY.verifyBannerTitle}
      data-testid="verify-email-banner"
      className="flex items-center gap-3 border-b border-border bg-bg-card px-4 py-2 text-sm"
    >
      {error ? (
        <AlertCircle className="h-5 w-5 shrink-0 text-text-danger" aria-hidden="true" />
      ) : (
        <MailWarning className="h-5 w-5 shrink-0 text-accent-amber" aria-hidden="true" />
      )}
      <p
        className={`min-w-0 flex-1 ${error ? 'text-text-danger' : 'text-text-secondary'}`}
        role={error ? 'alert' : 'status'}
      >
        {error || (sent ? COPY.verifyBannerSent(user.email) : COPY.verifyBannerBody(user.email))}
      </p>
      <Button type="button" variant="ghost" isLoading={busy} disabled={busy} onClick={resend}>
        {error ? 'Try again' : sent ? COPY.verifyResendLink : COPY.verifySendLink}
      </Button>
      <button
        type="button"
        onClick={dismiss}
        aria-label={COPY.verifyBannerDismiss}
        className="inline-flex min-h-11 min-w-11 items-center justify-center text-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
      >
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
  );
}
