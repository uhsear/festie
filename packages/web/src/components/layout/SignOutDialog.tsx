import { useEffect, useState } from 'react';
import { COPY } from '@festie/shared/constants';
import { endCheckins, runningCheckins } from '@festie/shared/services/checkin';
import { useUIStore } from '@festie/shared/stores/uiStore';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSignOut: () => void | Promise<void>;
}

/**
 * The one sign-out question. It opens once it knows whether a check-in timer runs (at most 1.5 s), so nobody signs out
 * past the warning, and its buttons never move under a finger. The timer ends only when the person asks for it.
 */
export default function SignOutDialog({ open, onOpenChange, onSignOut }: Props) {
  const unsent = useUIStore((s) => s.pendingSync + s.failedSync.length);
  const [ready, setReady] = useState(false);
  const [timers, setTimers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!open) return;
    let live = true;
    void runningCheckins().then((crewIds) => {
      if (!live) return;
      setTimers(crewIds);
      setError(undefined);
      setReady(true);
    });
    return () => {
      live = false;
      setReady(false);
    };
  }, [open]);

  async function endTimerAndSignOut() {
    setBusy(true);
    const failure = await endCheckins(timers);
    if (failure) {
      setTimers(await runningCheckins());
      setError(failure);
    } else await onSignOut();
    setBusy(false);
  }

  return (
    <ConfirmDialog
      open={open && ready}
      onOpenChange={onOpenChange}
      title={COPY.auth.signOut}
      description={COPY.auth.signOutConfirm(unsent, timers.length > 0)}
      confirmLabel={COPY.auth.signOut}
      destructive
      onConfirm={onSignOut}
      busy={busy}
      error={error}
    >
      {timers.length > 0 && (
        <Button size="lg" fullWidth disabled={busy} onClick={() => void endTimerAndSignOut()}>
          {COPY.auth.signOutEndTimer}
        </Button>
      )}
    </ConfirmDialog>
  );
}
