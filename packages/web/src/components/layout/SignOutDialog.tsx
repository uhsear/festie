import { useEffect, useRef, useState } from 'react';
import { COPY } from '@festie/shared/constants';
import { endCheckins, runningCheckins, type RunningCheckins } from '@festie/shared/services/checkin';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { updatePendingCount } from '../../hooks/useOfflineQueue';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSignOut: () => void | Promise<void>;
  /** The question shows now. Until then the row that asked for it says that it is busy. */
  onReady: () => void;
}

/**
 * The one sign-out question. It opens once it knows whether a check-in timer runs (at most 1.5 s), so nobody signs out
 * past the warning, and its buttons never move under a finger. The timer ends only when the person asks for it.
 */
export default function SignOutDialog({ open, onOpenChange, onSignOut, onReady }: Props) {
  const unsent = useUIStore((s) => s.pendingSync + s.failedSync.length);
  const [ready, setReady] = useState(false);
  const [{ crewIds, timer }, setTimers] = useState<RunningCheckins>({ crewIds: [], timer: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // Callers pass an inline function: a ref keeps the read from starting again on every render.
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onReadyRef.current = onReady;
  });

  useEffect(() => {
    if (!open) return;
    let live = true;
    updatePendingCount().catch((err: unknown) => console.warn('Sign-out: counting the unsent changes failed', err));
    void runningCheckins().then((found) => {
      if (!live) return;
      setTimers(found);
      setError(undefined);
      setReady(true);
      onReadyRef.current();
    });
    return () => {
      live = false;
      setReady(false);
    };
  }, [open]);

  async function endTimerAndSignOut() {
    setBusy(true);
    const failure = await endCheckins(crewIds);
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
      description={COPY.auth.signOutConfirm(unsent, timer)}
      confirmLabel={COPY.auth.signOut}
      destructive
      onConfirm={onSignOut}
      busy={busy}
      error={error}
    >
      {crewIds.length > 0 && (
        <Button size="lg" fullWidth disabled={busy} onClick={() => void endTimerAndSignOut()}>
          {COPY.auth.signOutEndTimer}
        </Button>
      )}
    </ConfirmDialog>
  );
}
