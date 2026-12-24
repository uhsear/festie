import React, { useEffect, useId, useState } from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import Button from './Button';
import Dialog from './Dialog';
import { cn } from '../../lib/utils';
import { inputBase } from '../../lib/styles';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Accessible name of the field when the title is not a good one (for example "Invite code"). Defaults to the title. */
  fieldLabel?: string;
  description?: string;
  placeholder?: string;
  defaultValue?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  inputType?: 'text' | 'email' | 'number' | 'password';
  onConfirm: (value: string) => void | Promise<void>;
  busy?: boolean;
  maxLength?: number;
  error?: string;
  /** Fires when the user edits the field, so the caller can clear a stale `error`. */
  onInputChange?: () => void;
  /** Shows a Paste button when the clipboard API exists. Maps the clipboard text to the field value; null leaves the field alone. */
  parsePaste?: (text: string) => string | null;
  /** Extra content under the buttons, such as an alternative way to confirm. */
  footer?: React.ReactNode;
  /** Where focus lands on close when the opener is gone. */
  returnFocusTo?: () => HTMLElement | null;
}

/**
 * Replacement for `window.prompt`. Built on the shared Dialog shell (Radix) so it ports
 * focus-trap, Escape handling, aria-modal, portal mounting, and click-outside
 * dismissal for free. Keeps the "inline text input + confirm/cancel" pattern
 * that made prompts convenient without the blocking, un-styleable native sheet.
 */
export default function PromptDialog({
  open,
  onOpenChange,
  title,
  fieldLabel,
  description,
  placeholder,
  defaultValue = '',
  confirmLabel = 'OK',
  cancelLabel = 'Cancel',
  inputType = 'text',
  onConfirm,
  busy = false,
  maxLength = 200,
  error,
  onInputChange,
  parsePaste,
  footer,
  returnFocusTo,
}: Props) {
  const [value, setValue] = useState(defaultValue);
  useEffect(() => { if (open) setValue(defaultValue); }, [open, defaultValue]);
  const uid = useId();
  const errorId = error ? `${uid}-error` : undefined;
  const descriptionId = description ? `${uid}-description` : undefined;
  const describedBy = [descriptionId, errorId].filter(Boolean).join(' ') || undefined;

  const canPaste = !!parsePaste && typeof navigator !== 'undefined' && !!navigator.clipboard?.readText;

  // Reads the clipboard only on tap. A denied permission leaves the field as it is.
  async function paste() {
    try {
      const parsed = parsePaste?.(await navigator.clipboard.readText());
      if (parsed) setValue(parsed);
    } catch {
      /* clipboard read denied or unavailable */
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!value.trim() || busy) return;
    // Passwords may start or end with spaces, so they go through untrimmed.
    await onConfirm(inputType === 'password' ? value : value.trim());
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title} description={description} descriptionId={descriptionId} closeDisabled={busy} returnFocusTo={returnFocusTo}>
      <form onSubmit={submit} className="space-y-3" {...(busy ? { 'aria-busy': true } : {})}>
        <div className="flex gap-2">
          <input
            data-autofocus
            type={inputType}
            value={value}
            maxLength={maxLength}
            onChange={(e) => {
              setValue(e.target.value);
              onInputChange?.();
            }}
            placeholder={placeholder}
            // readOnly, not disabled: a disabled field drops keyboard focus to the page.
            readOnly={busy}
            {...(inputType === 'password' ? { autoComplete: 'current-password' } : {})}
            aria-label={fieldLabel ?? title}
            aria-describedby={describedBy}
            {...(error ? { 'aria-invalid': true } : {})}
            className={cn(inputBase,'min-w-0')}
          />
          {canPaste && (
            <Button variant="secondary" type="button" className="min-h-11 shrink-0" disabled={busy} onClick={paste}>
              Paste
            </Button>
          )}
        </div>
        {error && (
          <p
            id={errorId}
            role="alert"
            className="text-sm text-[var(--color-text-danger)] field-error-enter"
          >
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <RadixDialog.Close asChild>
            <Button variant="secondary" type="button" className="flex-1 min-h-11" disabled={busy}>
              {cancelLabel}
            </Button>
          </RadixDialog.Close>
          <Button
            type="submit"
            variant="primary"
            isLoading={busy}
            loadingLabel="Working…"
            disabled={!value.trim()}
            className="flex-1 min-h-11"
          >
            {confirmLabel}
          </Button>
        </div>
      </form>
      {footer}
    </Dialog>
  );
}
