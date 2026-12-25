import { AlertCircle, MailCheck, MailWarning } from 'lucide-react';
import { useAuthStore } from '@festie/shared';
import { useActiveSos } from '@festie/shared/hooks';
import { useResendVerification, useVerificationSent } from '@festie/shared/hooks/useResendVerification';
import { useAnnouncementStore } from '@festie/shared/stores/announcementStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { ACCOUNT_FIRST_LOAD_COPY as COPY } from '@festie/shared/constants/accountFirstLoadCopy';
import { pickBannerAnnouncement, shouldShowVerifyEmailBanner } from '@festie/shared/utils';
import { cn } from '../../lib/utils';
import Button from '../ui/Button';
import Notice, { NOTICE_GROUND } from '../ui/Notice';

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

  const ask = COPY.verifyBannerBody(user.email);
  // A long address breaks after its @ first.
  const cut = ask.lastIndexOf('@') + 1;

  return (
    <div className={NOTICE_GROUND}>
      <Notice
        flat
        role="region"
        aria-label={COPY.verifyBannerTitle}
        data-testid="verify-email-banner"
        // Keeps the button beside the words down to 320 px.
        className="max-[359px]:[&>div>div:first-child]:basis-28"
        sign={error ? AlertCircle : sent ? MailCheck : MailWarning}
        // A phone gives the room to the address.
        signClassName={error ? undefined : 'max-sm:hidden'}
        tone={error ? 'failed' : sent ? 'done' : 'wait'}
        title={
          // One paragraph for the three states, so the live region is there before its words change.
          <p className={cn('min-w-[8rem] max-[359px]:min-w-0', (error || sent) && 'font-normal')} role={error ? 'alert' : 'status'}>
            {error || (sent ? COPY.verifyBannerSent(user.email) : (
              // Under 360 px an address takes four lines and pushes the map card under the SOS button, so the words of the phone app stand there.
              <>
                <span className="max-[359px]:hidden">{ask.slice(0, cut)}<wbr />{ask.slice(cut)}</span>
                <span className="min-[360px]:hidden">{COPY.verifyBannerTitle}</span>
              </>
            ))}
          </p>
        }
        action={
          <Button type="button" variant="utility" isLoading={busy} loadingLabel={COPY.verifySending} disabled={cooldown > 0} title={cooldown > 0 ? COPY.verifyCooldownA11y(cooldown) : undefined} onClick={resend}>
            {error ? 'Try again' : sent ? COPY.verifyResendLink : COPY.verifySendLink}
          </Button>
        }
        onClose={dismiss}
        closeProps={{ label: COPY.verifyBannerDismiss }}
      />
    </div>
  );
}
