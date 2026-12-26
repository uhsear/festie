import { useRef, type ReactNode } from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import IconButton from './IconButton';
import { surfaceCard, surfaceSteps, surfaceTitle } from './surface';
import { useReturnFocus } from '../../hooks/useReturnFocus';
import { leaveToDialogOnTop } from '../../lib/dialogOnTop';
import { keepOpenForToast } from '../../lib/toastPress';
import { cn } from '../../lib/utils';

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
  /** A yes or no, or a field to fill in. Its Cancel closes it, so it has no X. Put YesNo in `footer`. */
  question?: boolean;
  /** The last row. It stays in view while the rest scrolls. */
  footer?: ReactNode;
  /** One height for all steps of a dialog, so the last row does not move. */
  steps?: boolean;
  /** A two-pane dialog: wide from md up, still full width on a phone. */
  wide?: boolean;
  /** Where focus lands on close when the opener is gone. */
  returnFocusTo?: () => HTMLElement | null;
  children?: ReactNode;
}

/**
 * The one centred modal shell. Radix supplies the focus trap, Escape,
 * aria-modal and portal; useReturnFocus restores focus. ConfirmDialog, PromptDialog and the
 * account modals all render through it so they open, close and trap alike.
 * The surface is opaque and the overlay shares the content's z-index, so a dialog opened from
 * another dialog (Follow from the picker) paints above it by DOM order and dims it.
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
  question = false,
  footer,
  steps = false,
  wide = false,
  returnFocusTo,
  children,
}: DialogProps) {
  const returnFocus = useReturnFocus(returnFocusTo);
  const contentRef = useRef<HTMLDivElement>(null);
  return (
    <RadixDialog.Root open={open} onOpenChange={(o) => { if (o || !closeDisabled) onOpenChange(o); }}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-[var(--z-modal)] bg-[var(--color-scrim)] dialog-overlay" />
        <RadixDialog.Content
          ref={contentRef}
          {...returnFocus}
          onPointerDownOutside={keepOpenForToast}
          onEscapeKeyDown={(e) => leaveToDialogOnTop(e, contentRef.current)}
          // Radix focuses the first tabbable (Close); a form field marked data-autofocus wins instead.
          // A question has no Close, so Cancel takes its place: a field would open the keyboard over the last row.
          onOpenAutoFocus={(e) => {
            const card = contentRef.current;
            const opener = document.activeElement?.getBoundingClientRect();
            // The card grows (.dialog-content) out of the control that opened it, measured from the middle of the window.
            if (card && opener?.width) card.style.transformOrigin = `calc(50% + ${opener.x + (opener.width - innerWidth) / 2}px) calc(50% + ${opener.y + (opener.height - innerHeight) / 2}px)`;
            returnFocus.onOpenAutoFocus();
            const first = card?.querySelector<HTMLElement>('[data-autofocus]') ?? (question && card?.lastElementChild?.querySelector('button'));
            if (!card || !first) return;
            e.preventDefault();
            const button = first.tagName === 'BUTTON';
            // On a phone held sideways the row starts below the edge. The card then takes the focus, where it is seen.
            const unseen = button && first.getBoundingClientRect().bottom > card.getBoundingClientRect().bottom;
            (unseen ? card : first).focus({ preventScroll: button });
          }}
          {...(description ? {} : { 'aria-describedby': undefined })}
          className={cn(
            surfaceCard,
            // The two grounds are bg-card in both themes. scroll-pb: a focused field scrolls clear of the last row.
            'bg-bg-secondary [:root[data-theme=daylight]_&]:bg-bg-card z-[var(--z-modal)] scroll-pb-24 space-y-4 p-5 *:shrink-0 dialog-content',
            wide && 'md:w-[min(48rem,calc(100vw-2rem))]',
            steps && surfaceSteps,
          )}
        >
          {/* Sticky so Close stays in view when the body scrolls (long lists, 200% zoom, landscape phones). */}
          <div className={question ? undefined : 'sticky -top-5 z-10 -mx-5 -mt-5 flex items-start justify-between gap-2 bg-inherit pt-3 pr-2 pl-5'}>
            <div className={question ? undefined : 'min-w-0 py-2.5'}>
              <RadixDialog.Title className={cn(surfaceTitle, icon && 'flex items-center gap-2')}>
                {icon}
                {title}
              </RadixDialog.Title>
            </div>
            {!question && (
              <RadixDialog.Close asChild>
                <IconButton label="Close" icon={<X className="w-5 h-5" />} disabled={closeDisabled} className="shrink-0" />
              </RadixDialog.Close>
            )}
          </div>
          {/* Not in the header: at 200% text it would stay in view with it and cover the buttons on a small phone. */}
          {description && (
            <RadixDialog.Description
              id={descriptionId}
              className={hideDescription ? 'sr-only' : cn('break-words text-sm text-text-secondary', question ? '-mt-3' : '-mt-4 pb-1')}
            >
              {description}
            </RadixDialog.Description>
          )}
          {children}
          {/* On a phone held sideways the row scrolls: pinned, it would hide the card and stand under a toast. */}
          {footer && <div className="short:static sticky -bottom-5 z-10 -mx-5 mt-auto -mb-5 bg-inherit px-5 pt-3 pb-5">{footer}</div>}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
