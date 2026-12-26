import { useState } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useFestivalStore } from '@festie/shared/stores';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { useInvitePreview, useJoinCrewByInvite } from '@festie/shared/hooks';
import { crewCopy, describeInvitePreview, inviteIsDead, inviteStatusMessage } from '@festie/shared/utils';
import { AUTH_COPY } from '@festie/shared/constants';
import { useToast } from '../../lib/toastContext';
import Sheet from '../ui/Sheet';
import Dialog from '../ui/Dialog';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import Button from '../ui/Button';

interface JoinCrewSheetProps {
  code: string | null;
  onClose: () => void;
  /** The control that started the join flow, refocused on close when the prompt that led here is gone. */
  returnFocusTo?: () => HTMLElement | null;
  /** Reopens the code prompt from a dead or full invite. Only for a typed code; a link has no prompt to go back to. */
  onTryAnother?: () => void;
}

/**
 * Invite confirmation: shows the crew, festival and spots left before the one
 * Join tap. Opens while `code` is set; reached by ?joinCrew= links and the
 * join-by-code prompt on /crew.
 */
export default function JoinCrewSheet({ code, onClose, returnFocusTo, onTryAnother }: JoinCrewSheetProps) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { status, preview } = useInvitePreview(code);
  const joinByInvite = useJoinCrewByInvite();
  const currentFestivalId = useFestivalStore((s) => s.currentFestival?.id);
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const [busy, setBusy] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  // The last step of a Discord sign-up asks its own question. Two dialogs hide each other from a screen reader and one
  // Escape closes both, so the invite waits for the next page.
  const { pathname } = useLocation();
  const open = !!code && pathname !== '/signup/finish';

  const lines = preview ? describeInvitePreview(preview) : null;
  const full = preview?.spotsLeft === 0;
  const unusable = inviteIsDead(status);
  const checking = status === 'loading';
  const switchNote =
    preview?.festivalId && preview.festivalName && preview.festivalId !== currentFestivalId
      ? `Joining switches you to ${preview.festivalName}.`
      : null;
  const statusMessage = inviteStatusMessage(status, true);

  const handleJoin = async () => {
    if (!code) return;
    setBusy(true);
    setJoinError(null);
    try {
      const outcome = await joinByInvite(code);
      // Before navigate: onClose rewrites the current address, and that would cancel a navigation already under way.
      onClose();
      if (outcome.kind === 'joined') {
        toast(crewCopy.joined(outcome.crew.name), 'success');
        navigate({ to: '/crew', search: { tab: 'members' } });
      } else if (outcome.kind === 'already') {
        toast(`You're already in ${outcome.crew.name}`, 'info');
        navigate({ to: '/crew', search: { tab: 'members' } });
      } else {
        toast("We'll join you when you're back online.", 'info');
      }
    } catch {
      // Stay open so the invite survives a transient failure and Join can be retried.
      const message = useCrewStore.getState().error || "Couldn't join this crew. Try again.";
      setJoinError(message);
    } finally {
      setBusy(false);
    }
  };

  const title = lines?.title ?? 'Crew invite';
  const onOpenChange = (next: boolean) => {
    if (!next) onClose();
  };
  const body = (
    <>
      <div className="space-y-1 text-sm text-text-secondary">
        {lines?.festivalLine && <p>{lines.festivalLine}</p>}
        {lines?.ownerLine && <p>{lines.ownerLine}</p>}
        {checking && <p role="status">{AUTH_COPY.inviteChecking}</p>}
        {!unusable && !full && !checking && <p>Crew members can see your picks and your status.</p>}
        {switchNote && <p>{switchNote}</p>}
        {statusMessage && <p role="status">{statusMessage}</p>}
        {joinError && (
          <p role="alert" className="text-[var(--color-text-danger)] field-error-enter">
            {joinError}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2 pt-2">
        {unusable || (full && onTryAnother) ? (
          <>
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
              Done
            </Button>
            {onTryAnother && (
              <Button type="button" className="flex-auto" onClick={onTryAnother}>
                Type an invite code
              </Button>
            )}
          </>
        ) : (
          <>
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
              Not now
            </Button>
            <Button
              type="button"
              className="flex-1"
              disabled={full || checking}
              isLoading={busy}
              loadingLabel="Joining…"
              onClick={handleJoin}
            >
              {full ? 'Crew is full' : 'Join crew'}
            </Button>
          </>
        )}
      </div>
    </>
  );

  // A centred dialog on desktop like the SOS, QR and confirm dialogs; a draggable bottom sheet on phones.
  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange} title={title} description={lines?.stateLine} returnFocusTo={returnFocusTo}>
        {body}
      </Dialog>
    );
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={title} description={lines?.stateLine} returnFocusTo={returnFocusTo}>
      {body}
    </Sheet>
  );
}
