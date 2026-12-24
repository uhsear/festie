import type { ReactNode } from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import IconButton from './IconButton';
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
  icon,
  modal = true,
  onCloseClick,
  className,
  returnFocusTo,
}: SheetProps & { onCatch: () => void }) {
  const returnFocus = useReturnFocus(returnFocusTo ?? mainRegion);
  const isLg = useMediaQuery('(min-width: 1024px)');
  useBackCloses(open);
  const { contentRef, overlayRef, forceMount } = useSheetDrag({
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
          // A non-modal sheet stays open while the page behind it is in use.
          onInteractOutside={modal ? undefined : (e) => e.preventDefault()}
          className={cn(
            'fixed bottom-0 inset-x-0 z-[var(--z-modal)] rounded-t-2xl bg-bg-primary border-t border-border-light',
            // At lg every sheet is a centred 420px panel, not a full-width bar.
            'lg:bottom-auto lg:inset-x-auto lg:top-1/2 lg:left-1/2 lg:-translate-x-1/2 lg:-translate-y-1/2 lg:w-[min(420px,calc(100vw-2rem))] lg:rounded-2xl lg:border lg:border-border-light',
            'shadow-2xl max-h-[90dvh] flex flex-col outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-aqua',
            className,
          )}
        >
          {/* Drag handle: visual affordance, the whole sheet drags. Hidden on desktop. */}
          <div aria-hidden="true" className="mx-auto mt-3 mb-2 h-1.5 w-12 rounded-full bg-text-muted/30 flex-shrink-0 lg:hidden" />

          {/* Outside the scroll area, so Close stays in view and the header always drags the sheet. */}
          <div className="flex flex-shrink-0 items-start justify-between gap-3 pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] pb-2 lg:pt-5">
            <div className="flex items-center gap-3 min-w-0">
              {icon}
              <div className="min-w-0">
                <RadixDialog.Title className="break-words text-base font-bold text-text-primary">{title}</RadixDialog.Title>
                {description && (
                  <RadixDialog.Description className="break-words text-xs text-text-secondary mt-0.5">{description}</RadixDialog.Description>
                )}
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
            className="flex min-h-0 flex-col space-y-4 overflow-y-auto overscroll-contain pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] pt-4 pb-[max(2rem,env(safe-area-inset-bottom))]"
          >
            {children}
          </div>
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
