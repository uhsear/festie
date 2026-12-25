import { useState } from 'react';
import { DISCORD_COPY } from '@festie/shared/constants/discordCopy';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { useDiscordSharing } from '../../hooks/useDiscordSharing';
import { FailedSign } from '../../lib/conceptIcons';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import Notice from '../ui/Notice';

interface Props {
  open: boolean;
  /** Called after an answer, so the caller can carry on. A failed save keeps the dialog open with the reason. */
  onDone: () => void;
}

// Halves of one row. When a half gets narrower than 124px they stack, in the same order.
const half = 'min-w-[min(100%,7.75rem)] flex-[1_1_calc(50%-4px)]';

/** The reason stands after the words, so scroll them to their end when it comes. */
const showEnd = (reason: HTMLElement | null) => {
  const card = reason?.closest('[role="dialog"]');
  if (card) card.scrollTop = card.scrollHeight;
};

/** Asks right after a Discord link or sign-up whether people in the Discord server may compare picks. Off unless the user taps Allow. */
export default function DiscordConsentDialog({ open, onDone }: Props) {
  const { setEnabled, saving } = useDiscordSharing(false);
  const [failed, setFailed] = useState('');

  const allow = async () => {
    setFailed('');
    try {
      await setEnabled(true);
    } catch (err) {
      setFailed(mapErrorToUserMessage(err, DISCORD_COPY.shareSaveFailed));
      return;
    }
    onDone();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onDone()}
      title={DISCORD_COPY.consentTitle}
      description={DISCORD_COPY.consentBody}
      closeDisabled={saving}
      question
      footer={
        // Both choices are the same Button at the same size and variant, so neither one is pushed.
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="lg" className={half} disabled={saving} onClick={onDone}>
            {DISCORD_COPY.deny}
          </Button>
          <Button variant="secondary" size="lg" className={half} isLoading={saving} onClick={() => void allow()}>
            {DISCORD_COPY.allow}
          </Button>
        </div>
      }
    >
      <p className="text-sm text-text-secondary">{DISCORD_COPY.roleNotice}</p>
      {/* With the words, not in the footer: at large text it would push the footer past the window. */}
      {failed && <Notice flat ref={showEnd} tone="wait" role="alert" sign={FailedSign} title={failed} />}
    </Dialog>
  );
}
