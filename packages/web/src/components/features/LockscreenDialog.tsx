import { COPY } from '@festie/shared/constants';
import type { LockscreenMode } from '@festie/shared/utils';
import Dialog from '../ui/Dialog';
import LockscreenPanel from './LockscreenPanel';

interface LockscreenDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialMode: LockscreenMode;
}

/** The dialog behind the schedule's "Lock screen image" button, which loads it on first touch. */
export default function LockscreenDialog({ open, onOpenChange, initialMode }: LockscreenDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={COPY.grid.lockScreenImageA11y}
      description={COPY.grid.lockScreenImageBody}
      wide
    >
      <LockscreenPanel initialMode={initialMode} />
    </Dialog>
  );
}
