import { useRef, type ReactNode } from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import IconButton from './IconButton';
import { surfaceCard, surfaceSteps, surfaceTitle } from './surface';
import { useReturnFocus } from '../../hooks/useReturnFocus';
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

/** The card grows out of the control that opened it. Both ends are measured from the middle of the window. */
function growFrom(opener: Element | null, card: HTMLElement) {
  if (!opener || opener === document.body) return;
  const { x, y, width, height } = opener.getBoundingClientRect();
  card.style.transformOrigin = `calc(50% + ${x + (width - innerWidth) / 2}px) calc(50% + ${y + (height - innerHeight) / 2}px)`;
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
          // Radix focuses the first tabbable (Close); a form field marked data-autofocus wins instead.
          onOpenAutoFocus={(e) => {
            growFrom(document.activeElement, e.currentTarget as HTMLElement);
            returnFocus.onOpenAutoFocus();
            const field = contentRef.current?.querySelector<HTMLElement>('[data-autofocus]');
            if (!field) return;
            e.preventDefault();
            field.focus();
          }}
          {...(description ? {} : { 'aria-describedby': undefined })}
          className={cn(
            surfaceCard,
            // The same colour as bg-card in both themes.
            'bg-bg-secondary [:root[data-theme=daylight]_&]:bg-bg-card',
            'z-[var(--z-modal)] space-y-4 p-5 dialog-content',
            wide && 'md:max-w-3xl',
            steps && [surfaceSteps, 'flex flex-col *:shrink-0'],
            // A focused field scrolls clear of the last row.
            !!footer && 'scroll-pb-24',
          )}
        >
          {/* Sticky so Close stays in view when the body scrolls (long lists, 200% zoom, landscape phones). */}
          <div className={question ? undefined : 'sticky -top-5 z-10 -mx-5 -mt-5 flex items-start justify-between gap-2 bg-inherit pt-3 pr-2 pb-1 pl-5'}>
            <div className={question ? undefined : 'min-w-0 pt-2.5 pb-1'}>
              <RadixDialog.Title className={cn(surfaceTitle, 'wrap-anywhere', !!icon && 'flex items-center gap-2')}>
                {icon}
                {title}
              </RadixDialog.Title>
              {description && (
                <RadixDialog.Description id={descriptionId} className={hideDescription ? 'sr-only' : 'mt-1 break-words text-sm text-text-secondary'}>
                  {description}
                </RadixDialog.Description>
              )}
            </div>
            {!question && (
              <RadixDialog.Close asChild>
                <IconButton label="Close" icon={<X className="w-5 h-5" />} disabled={closeDisabled} className="shrink-0" />
              </RadixDialog.Close>
            )}
          </div>
          {children}
          {/* On a phone held sideways the row scrolls: pinned, it would hide the card and stand under a toast. */}
          {footer && <div className="short:static sticky -bottom-5 z-10 -mx-5 mt-auto -mb-5 bg-inherit px-5 pt-3 pb-5">{footer}</div>}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
