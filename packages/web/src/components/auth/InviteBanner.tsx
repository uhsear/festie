import { useEffect, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { AUTH_COPY } from '@festie/shared/constants';
import { useFestivalStore } from '@festie/shared/stores';
import { useInvitePreview } from '@festie/shared/hooks';
import { describeInvitePreview, inviteStatusMessage } from '@festie/shared/utils';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { useToast } from '../../lib/toastContext';
import Button from '../ui/Button';
import { readPendingInviteCode } from './invite';

/**
 * Tells a guest what they are joining. Renders nothing unless the visit carries
 * an invite code, so it is safe to place on every auth screen.
 */
export default function InviteBanner() {
  const [code] = useState(readPendingInviteCode);
  const { status, preview } = useInvitePreview(code);
  const navigate = useNavigate();
  const { toast } = useToast();
  // Show the result after first paint: a live region present at load is not announced.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!code) return null;

  const box = 'w-full max-w-[360px] mb-6 rounded-lg border border-border-light bg-bg-card p-4 text-left relative z-[1]';
  // Reserve the banner's height so the form does not jump when the preview arrives.
  if (status === 'loading' || !mounted) return <div aria-hidden="true" data-testid="invite-banner-loading" className={`${box} min-h-[150px]`} />;
  if (status !== 'ready' || !preview) {
    return (
      <div className={box} role="alert">
        <p className="text-[length:var(--font-size-14)] text-text-secondary">{inviteStatusMessage(status, false)}</p>
      </div>
    );
  }

  const { title, stateLine, festivalLine, ownerLine } = describeInvitePreview(preview);
  const line = 'mt-1 break-words text-[length:var(--font-size-14)] text-text-secondary';
  return (
    <div className={box} role="status">
      <p className="text-[length:var(--font-size-12)] font-medium uppercase tracking-wide text-text-muted">
        {AUTH_COPY.inviteEyebrow}
      </p>
      <p className="mt-1 break-words font-display text-xl font-bold text-text-primary">{title}</p>
      <p className={line}>{stateLine}</p>
      {festivalLine && <p className={line}>{festivalLine}</p>}
      {ownerLine && <p className={line}>{ownerLine}</p>}
      {preview.festivalId && (
        <Button
          variant="secondary"
          className="mt-3 w-full"
          onClick={async () => {
            // The pending join code stays in sessionStorage so the join resumes after sign-up.
            try {
              await useFestivalStore.getState().selectFestival(preview.festivalId!);
            } catch (err) {
              toast(mapErrorToUserMessage(err, AUTH_COPY.inviteOpenFailed), 'error');
              return;
            }
            navigate({ to: '/cards' });
          }}
        >
          {AUTH_COPY.inviteSeeLineup}
        </Button>
      )}
      <p className="mt-2 text-[length:var(--font-size-14)] text-text-secondary">
        {AUTH_COPY.inviteNextStep}
      </p>
    </div>
  );
}
