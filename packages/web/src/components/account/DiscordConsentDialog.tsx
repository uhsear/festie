import { DISCORD_COPY } from '@festie/shared/constants/discordCopy';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { useToast } from '../../lib/toastContext';
import { useDiscordSharing } from '../../hooks/useDiscordSharing';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';

interface Props {
  open: boolean;
  /** Called after either button, and after a failed save, so the caller can carry on. */
  onDone: () => void;
}

/** Asks right after a Discord link or sign-up whether people in the Discord server may compare picks. Off unless the user taps Allow. */
export default function DiscordConsentDialog({ open, onDone }: Props) {
  const { toast } = useToast();
  const { setEnabled, saving } = useDiscordSharing(false);

  const allow = async () => {
    try {
      await setEnabled(true);
    } catch (err) {
      toast(mapErrorToUserMessage(err, DISCORD_COPY.shareSaveFailed), 'error');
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
    >
      <p className="mb-4 text-sm text-text-secondary">{DISCORD_COPY.roleNotice}</p>
      {/* Both choices are the same Button at the same size and variant, so neither one is pushed. */}
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1 min-h-11" disabled={saving} onClick={onDone}>
          {DISCORD_COPY.deny}
        </Button>
        <Button variant="secondary" className="flex-1 min-h-11" isLoading={saving} onClick={() => void allow()}>
          {DISCORD_COPY.allow}
        </Button>
      </div>
    </Dialog>
  );
}
