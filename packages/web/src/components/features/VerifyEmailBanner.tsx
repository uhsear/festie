import { AlertCircle, MailWarning, X } from 'lucide-react';
import { useAuthStore } from '@festie/shared';
import { useActiveSos } from '@festie/shared/hooks';
import { useResendVerification, useVerificationSent } from '@festie/shared/hooks/useResendVerification';
import { useAnnouncementStore } from '@festie/shared/stores/announcementStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { ACCOUNT_FIRST_LOAD_COPY as COPY } from '@festie/shared/constants/accountFirstLoadCopy';
import { pickBannerAnnouncement, shouldShowVerifyEmailBanner } from '@festie/shared/utils';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';

/** Persistent, dismissible nudge for a signed-in user whose email is not confirmed yet. Blocks nothing. */
export default function VerifyEmailBanner() {
  const user = useAuthStore((s) => s.user);
  const dismissed = useUIStore((s) => s.verifyBannerDismissed);
  const dismiss = useUIStore((s) => s.dismissVerifyBanner);
  // A non-urgent nudge waits while an SOS or an announcement holds the top of the page (mobile does the same).
  const sosActive = useActiveSos().length > 0;
  const announcementShowing = useAnnouncementStore((s) => !!pickBannerAnnouncement(s.items, s.dismissed));
  const { busy, sent, error, resend } = useResendVerification();
  const { cooldown } = useVerificationSent();

  if (sosActive || announcementShowing || !shouldShowVerifyEmailBanner(user, dismissed) || !user?.email) return null;

  return (
    <div
      role="region"
      aria-label={COPY.verifyBannerTitle}
      data-testid="verify-email-banner"
      className="flex flex-wrap items-center gap-x-2 border-b border-border bg-bg-card pl-[max(1rem,env(safe-area-inset-left))] pr-4 py-2 text-sm max-sm:gap-x-1 max-sm:py-1 max-sm:pr-1"
    >
      {error ? (
        <AlertCircle className="h-5 w-5 shrink-0 text-text-danger" aria-hidden="true" />
      ) : (
        <MailWarning className="h-5 w-5 shrink-0 text-accent-amber max-sm:hidden" aria-hidden="true" />
      )}
      <p
        className={`min-w-[8rem] flex-1 [overflow-wrap:anywhere] max-sm:text-xs max-sm:leading-normal ${error ? 'text-text-danger' : 'text-text-secondary'}`}
        role={error ? 'alert' : 'status'}
      >
        {error || (sent ? COPY.verifyBannerSent(user.email) : COPY.verifyBannerBody(user.email))}
      </p>
      <div className="ml-auto flex items-center gap-x-2 max-sm:gap-x-1">
        <Button type="button" variant="ghost" size="sm" isLoading={busy} loadingLabel={COPY.verifySending} aria-disabled={cooldown > 0} title={cooldown > 0 ? COPY.verifyCooldownA11y(cooldown) : undefined} onClick={resend} className="aria-disabled:opacity-60">
          {error ? 'Try again' : sent ? COPY.verifyResendLink : COPY.verifySendLink}
        </Button>
        <IconButton label={COPY.verifyBannerDismiss} icon={<X className="h-5 w-5" aria-hidden="true" />} onClick={dismiss} />
      </div>
    </div>
  );
}
