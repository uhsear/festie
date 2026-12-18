import { useState, type ReactNode } from 'react';
import { Drawer } from 'vaul';
import { X } from 'lucide-react';
import IconButton from './IconButton';
import { cn } from '../../lib/utils';
import { useReturnFocus } from '../../hooks/useReturnFocus';

// A sheet opened from a URL has no opener to refocus, so land on the page's main region.
function mainRegion() {
  const main = document.getElementById('main-content');
  main?.setAttribute('tabindex', '-1');
  return main;
}

interface SheetProps {
  open: boolean;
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
  title,
  description,
  children,
  icon,
  modal = true,
  onCloseClick,
  className,
  returnFocusTo,
}: SheetProps) {
  const returnFocus = useReturnFocus(returnFocusTo ?? mainRegion);
  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange} dismissible modal={modal}>
      <Drawer.Portal>
        {modal && <Drawer.Overlay className="fixed inset-0 z-[var(--z-overlay)] bg-[var(--color-scrim)] backdrop-blur-sm" />}
        <Drawer.Content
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
          className={cn(
            'fixed bottom-0 inset-x-0 z-[var(--z-modal)] rounded-t-2xl bg-bg-primary border-t border-border-light',
            // At lg every sheet is a centred 420px panel, not a full-width bar.
            'lg:bottom-auto lg:inset-x-auto lg:top-1/2 lg:left-1/2 lg:-translate-x-1/2 lg:-translate-y-1/2 lg:w-[min(420px,calc(100vw-2rem))] lg:rounded-2xl lg:border lg:border-border-light',
            'shadow-2xl p-5 pb-[max(2rem,env(safe-area-inset-bottom))] space-y-4 max-h-[90dvh] overflow-y-auto flex flex-col outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-aqua',
            className,
          )}
        >
          {/* Drag handle: visual affordance, vaul does the physics. Hidden on desktop. */}
          <div aria-hidden="true" className="mx-auto -mt-2 mb-2 h-1.5 w-12 rounded-full bg-text-muted/30 flex-shrink-0 lg:hidden" />

          {/* Sticky so Close stays in view when the body scrolls. */}
          <div className="sticky top-0 z-10 -mx-5 flex items-start justify-between gap-3 bg-inherit px-5 pb-2">
            <div className="flex items-center gap-3 min-w-0">
              {icon}
              <div className="min-w-0">
                <Drawer.Title className="break-words text-base font-bold text-text-primary">{title}</Drawer.Title>
                {description && (
                  <Drawer.Description className="break-words text-xs text-text-secondary mt-0.5">{description}</Drawer.Description>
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
          {children}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

/**
 * The one bottom-sheet shell, built on vaul: drag handle, drag-to-dismiss,
 * Escape, focus trap (when modal) and focus return. PendingSyncSheet and
 * IOSInstallDrawer render through it. DetailPanel keeps its own drawer.
 * Nothing renders until `open` has been true once: a closed vaul root costs a ~200 ms scroll
 * listener setup at first commit. It then stays mounted, so the exit animation and focus return run.
 */
export default function Sheet(props: SheetProps) {
  const [mounted, setMounted] = useState(props.open);
  if (props.open && !mounted) setMounted(true);
  return mounted ? <SheetBody {...props} /> : null;
}
