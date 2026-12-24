import { useRef, type ReactNode } from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import IconButton from './IconButton';
import { useReturnFocus } from '../../hooks/useReturnFocus';
import { keepOpenForToast } from '../../lib/toastPress';

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** Id for the description, so a field inside the dialog can reference it with aria-describedby. */
  descriptionId?: string;
  /** Keep the description for screen readers only. */
  hideDescription?: boolean;
  /** Icon shown before the title. */
  icon?: ReactNode;
  /** Block the close button, Escape and outside click while an action is in flight. */
  closeDisabled?: boolean;
  /** A two-pane dialog: wide from md up, still full width on a phone. */
  wide?: boolean;
  /** Where focus lands on close when the opener is gone. */
  returnFocusTo?: () => HTMLElement | null;
  children: ReactNode;
}

/**
 * The one centred modal shell. Radix supplies the focus trap, Escape,
 * aria-modal and portal; useReturnFocus restores focus. ConfirmDialog, PromptDialog and the
 * account modals all render through it so they open, close and trap alike.
 * The surface is opaque and the overlay shares the content's z-index, so a dialog opened from
 * another dialog (Follow from the picker) paints above it by DOM order and dims and blurs it.
 */
export default function Dialog({
  open,
  onOpenChange,
  title,
  description,
  descriptionId,
  hideDescription = false,
  icon,
  closeDisabled = false,
  wide = false,
  returnFocusTo,
  children,
}: DialogProps) {
  const returnFocus = useReturnFocus(returnFocusTo);
  const contentRef = useRef<HTMLDivElement>(null);
  return (
    <RadixDialog.Root open={open} onOpenChange={(o) => { if (o || !closeDisabled) onOpenChange(o); }}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-[var(--z-modal)] bg-[var(--color-scrim)] backdrop-blur-sm dialog-overlay" />
        <RadixDialog.Content
          ref={contentRef}
          {...returnFocus}
          onPointerDownOutside={keepOpenForToast}
          // Radix focuses the first tabbable (Close); a form field marked data-autofocus wins instead.
          onOpenAutoFocus={(e) => {
            returnFocus.onOpenAutoFocus();
            const field = contentRef.current?.querySelector<HTMLElement>('[data-autofocus]');
            if (!field) return;
            e.preventDefault();
            field.focus();
          }}
          {...(description ? {} : { 'aria-describedby': undefined })}
          className={`fixed left-1/2 top-1/2 z-[var(--z-modal)] w-[92vw] ${wide ? 'max-w-sm md:max-w-3xl' : 'max-w-sm'} max-h-[90dvh] overflow-y-auto -translate-x-1/2 -translate-y-1/2
                     rounded-2xl bg-bg-secondary [:root[data-theme=daylight]_&]:bg-bg-card border border-border-light shadow-2xl p-5 space-y-4 dialog-content`}
        >
          {/* Sticky so Close stays in view when the body scrolls (long lists, 200% zoom, landscape phones). */}
          <div className="sticky -top-5 z-10 -mx-5 -mt-5 flex items-start justify-between gap-3 bg-inherit px-5 pb-2 pt-5">
            <div className="min-w-0">
              <RadixDialog.Title
                className={`break-words text-base font-bold text-text-primary${icon ? ' flex items-center gap-2' : ''}`}
              >
                {icon}
                {title}
              </RadixDialog.Title>
              {description && (
                <RadixDialog.Description id={descriptionId} className={hideDescription ? 'sr-only' : 'mt-1 break-words text-sm text-text-secondary'}>
                  {description}
                </RadixDialog.Description>
              )}
            </div>
            <RadixDialog.Close asChild>
              <IconButton label="Close" icon={<X className="w-5 h-5" />} disabled={closeDisabled} className="shrink-0" />
            </RadixDialog.Close>
          </div>
          {children}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
