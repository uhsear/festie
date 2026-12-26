import { useEffect, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { AlertCircle } from 'lucide-react';
import { AUTH_COPY } from '@festie/shared/constants';
import { useFestivalStore } from '@festie/shared/stores';
import { useInvitePreview } from '@festie/shared/hooks';
import { describeInvitePreview, inviteIsDead, inviteStatusMessage } from '@festie/shared/utils';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { useToast } from '../../lib/toastContext';
import Button from '../ui/Button';
import AuthNotice from './AuthNotice';
import { readPendingInviteCode } from './invite';

/**
 * Tells a guest what they are joining: the crew leads. The server does not know who sent the link, so no line says so. Renders nothing unless the visit
 * carries an invite code, so it is safe to place on every auth screen.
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

  const row = 'mb-6 border-y border-border-edge py-4';
  // Reserve the row's height so the form does not jump when the preview arrives.
  if (status === 'loading' || !mounted) return <div aria-hidden="true" data-testid="invite-banner-loading" className={`${row} min-h-[196px]`} />;
  if (status !== 'ready' || !preview) {
    return <AuthNotice role="alert" sign={AlertCircle} tone={inviteIsDead(status) ? 'failed' : 'wait'} text={inviteStatusMessage(status, false) ?? ''} className="mb-6" />;
  }

  const { title, stateLine, festivalLine, ownerLine } = describeInvitePreview(preview);
  const full = preview.spotsLeft <= 0;
  return (
    <div className={`${row} text-sm text-text-secondary`} role="status">
      <p className="break-words text-base font-semibold text-text-primary">{title}</p>
      {!full && <p>{AUTH_COPY.inviteSavedSpot}</p>}
      <p className="mt-1">{stateLine}</p>
      {festivalLine && <p className="break-words">{festivalLine}</p>}
      {ownerLine && <p className="break-words">{ownerLine}</p>}
      <p className="mt-1">{full ? AUTH_COPY.inviteFull : AUTH_COPY.inviteNextStep}</p>
      {preview.festivalId && (
        <Button
          variant="quiet"
          className="mt-3"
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
    </div>
  );
}
