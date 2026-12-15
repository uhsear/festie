import React, { useState } from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import Button from './Button';
import Dialog from './Dialog';
import { useReauthPromptOpen } from '../../hooks/reauthPromptOpen';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
  busy?: boolean;
}

/**
 * Styled confirmation modal built on the shared Dialog shell — mirrors
 * PromptDialog without the text input. Used for destructive actions
 * (leave/delete crew) so they get focus-trap, Escape handling, and
 * consistent styling instead of the unstyled native window.confirm.
 */
export default function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  busy = false,
}: Props) {
  // A password prompt raised by the confirmed action replaces this dialog. Once it has,
  // stay hidden until the caller closes this one or the request ends, so it does not flash
  // back mid-request but returns after a cancelled prompt that leaves `open` set.
  const promptOpen = useReauthPromptOpen();
  const [yielded, setYielded] = useState(false);
  if (open && promptOpen && !yielded) setYielded(true);
  if (yielded && !promptOpen && (!open || !busy)) setYielded(false);
  return (
    <Dialog open={open && !yielded} closeDisabled={busy} onOpenChange={(o) => { if (o || !busy) onOpenChange(o); }} title={title} description={description}>
      <div className="flex gap-2">
        <RadixDialog.Close asChild>
          <Button variant="secondary" type="button" disabled={busy} className="flex-1 min-h-11">
            {cancelLabel}
          </Button>
        </RadixDialog.Close>
        <Button
          type="button"
          variant={destructive ? 'danger' : 'primary'}
          isLoading={busy}
          disabled={busy}
          onClick={() => onConfirm()}
          className="flex-1 min-h-11"
        >
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
