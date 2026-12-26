import type { ReactNode } from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import IconButton from './IconButton';
import { surfaceSteps, surfaceTitle } from './surface';
import { surfaceSheet } from './surfaceSheet';
import { leaveToDialogOnTop } from '../../lib/dialogOnTop';
import { keepOpenForToast } from '../../lib/toastPress';
import { cn } from '../../lib/utils';
import { useBackCloses } from '../../hooks/useBackCloses';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { mainRegion, useOpeningCount, useReturnFocus } from '../../hooks/useReturnFocus';
import { useSheetDrag } from '../../hooks/useSheetDrag';

interface SheetProps {
  open: boolean;
  /** Called with true when a finger catches the sheet on its way out. A parent that cannot reopen it may ignore that. */
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  /** The last row, for example ActionRow. It never scrolls. */
  footer?: ReactNode;
  /** One height for all steps of a sheet, so the last row does not move. */
  steps?: boolean;
  /** Leading image beside the title (for example an app icon). */
  icon?: ReactNode;
  /** Non-modal sheets have no scrim and let taps through to the page behind. Default true. */
  modal?: boolean;
  /** Overrides what the header Close button does. Defaults to onOpenChange(false). */
  onCloseClick?: () => void;
  /** Extra classes on the sheet panel, for example a desktop layout. */
  className?: string;
  /** Where focus lands on close when the opener is gone. Defaults to the page's main region. */
  returnFocusTo?: () => HTMLElement | null;
}

function SheetBody({
  open,
  onOpenChange,
  onCatch,
  title,
  description,
  children,
  footer,
  steps = false,
  icon,
  modal = true,
  onCloseClick,
  className,
  returnFocusTo,
}: SheetProps & { onCatch: () => void }) {
  const returnFocus = useReturnFocus(returnFocusTo ?? mainRegion);
  const isLg = useMediaQuery('(min-width: 1024px)');
  useBackCloses(open);
  const { sheet: card, contentRef, overlayRef, forceMount } = useSheetDrag({
    open,
    enabled: !isLg,
    onDismiss: () => onOpenChange(false),
    onCatch,
  });
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange} modal={modal}>
      <RadixDialog.Portal forceMount={forceMount}>
        {modal && (
          <RadixDialog.Overlay
            ref={overlayRef}
            data-sheet-overlay
            className="fixed inset-0 z-[var(--z-overlay)] bg-[var(--color-scrim)]"
          />
        )}
        <RadixDialog.Content
          ref={contentRef}
          data-sheet="card"
          {...(description ? {} : { 'aria-describedby': undefined })}
          // Radix leaves focus outside when the sheet opens from a URL, and with no
          // Dialog.Trigger it has nowhere to return focus. Do both here.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            const opener = document.activeElement;
            returnFocus.onOpenAutoFocus();
            const sheet = e.currentTarget as HTMLElement;
            // Opened from a URL there is no opener and no prior input: focus is programmatic, so the ring would show
            // for a mouse or touch user. Opened from a control, the browser decides, so keyboard users keep the ring.
            sheet.toggleAttribute('data-focus-sink', !opener || opener === document.body);
            sheet.focus();
          }}
          onCloseAutoFocus={returnFocus.onCloseAutoFocus}
          onPointerDownOutside={keepOpenForToast}
          onEscapeKeyDown={(e) => leaveToDialogOnTop(e, card)}
          // A non-modal sheet stays open while the page behind it is in use.
          onInteractOutside={modal ? undefined : (e) => e.preventDefault()}
          className={cn(
            surfaceSheet,
            'z-[var(--z-modal)] outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-aqua',
            steps && surfaceSteps,
            className,
          )}
        >
          {/* Drag handle: visual affordance, the whole sheet drags. Hidden on desktop. */}
          <div aria-hidden="true" className="absolute top-2 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-text-muted lg:hidden" />

          {/* Outside the scroll area, so Close stays in view and the header always drags the sheet. */}
          <div className="flex flex-shrink-0 items-start justify-between gap-2 pt-6 pr-[max(0.5rem,env(safe-area-inset-right))] pl-[max(1.25rem,env(safe-area-inset-left))] lg:pt-3">
            <div className="flex min-w-0 items-center gap-3 py-2.5">
              {icon}
              <div className="min-w-0">
                <RadixDialog.Title className={`break-words ${surfaceTitle}`}>{title}</RadixDialog.Title>
              </div>
            </div>
            <IconButton
              label="Close"
              icon={<X className="w-5 h-5" />}
              onClick={onCloseClick ?? (() => onOpenChange(false))}
              className="flex-shrink-0"
            />
          </div>
          <div
            data-sheet-body
            className="flex min-h-0 flex-col space-y-4 overflow-y-auto overscroll-contain pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] pt-1 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          >
            {/* It scrolls: in the fixed header, a long title at large text left the body no room. */}
            {description && (
              <RadixDialog.Description className="-mt-1 break-words text-sm text-text-secondary">{description}</RadixDialog.Description>
            )}
            {children}
          </div>
          {footer && (
            <div className="mt-auto flex-shrink-0 pt-2 pr-[max(1.25rem,env(safe-area-inset-right))] pb-[max(1.25rem,env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))]">
              {footer}
            </div>
          )}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

/**
 * The one bottom-sheet shell, built on Radix Dialog and useSheetDrag: drag handle, drag-to-dismiss,
 * Escape, focus trap (when modal) and focus return. PendingSyncSheet and
 * IOSInstallDrawer render through it. DetailPanel keeps its own shell on the same hook.
 * Nothing renders until `open` has been true once. It then stays mounted, so the exit animation and focus return run.
 */
export default function Sheet(props: SheetProps) {
  const [opening, keepMount] = useOpeningCount(props.open);
  if (!opening) return null;
  return (
    <SheetBody
      key={opening}
      {...props}
      onCatch={() => {
        keepMount();
        props.onOpenChange(true);
      }}
    />
  );
}
