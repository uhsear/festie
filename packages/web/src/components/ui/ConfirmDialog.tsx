import React, { useState } from 'react';
import { YesNo } from './ActionRow';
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
  /** Why the confirmed action failed, shown inline so it is not lost behind the modal. */
  error?: string;
  /** Where focus lands on close when the opener is gone, for example a button in a sheet that closed. */
  returnFocusTo?: () => HTMLElement | null;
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
  error,
  returnFocusTo,
}: Props) {
  // A password prompt raised by the confirmed action replaces this dialog. Once it has,
  // stay hidden until the caller closes this one or the request ends, so it does not flash
  // back mid-request but returns after a cancelled prompt that leaves `open` set.
  const promptOpen = useReauthPromptOpen();
  const [yielded, setYielded] = useState(false);
  if (open && promptOpen && !yielded) setYielded(true);
  if (yielded && !promptOpen && (!open || !busy)) setYielded(false);
  return (
    <Dialog
      question
      open={open && !yielded}
      closeDisabled={busy}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      returnFocusTo={returnFocusTo}
      footer={
        <YesNo
          no={{ label: cancelLabel, disabled: busy, onClick: () => onOpenChange(false) }}
          yes={{ label: confirmLabel, isLoading: busy, loadingLabel: 'Working…', onClick: () => onConfirm() }}
          danger={destructive}
        />
      }
    >
      {error && (
        <p role="alert" className="text-sm text-[var(--color-text-danger)] field-error-enter">
          {error}
        </p>
      )}
    </Dialog>
  );
}
