import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle, Info, AlertTriangle, X, RotateCcw } from 'lucide-react';
import { useToast, useToasts } from '../../lib/toastContext';
import { cn } from '../../lib/utils';

const OPEN_MODAL = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]';

/**
 * The newest open Radix modal, or null. A modal's focus trap refuses focus outside its content, so
 * while one is open the toast region renders inside it and Undo/Dismiss stay reachable with Tab.
 */
function useOpenModal(active: boolean): HTMLElement | null {
  const [modal, setModal] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!active) {
      setModal(null);
      return;
    }
    const find = () => setModal([...document.querySelectorAll<HTMLElement>(OPEN_MODAL)].pop() ?? null);
    find();
    const observer = new MutationObserver(find);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state'] });
    return () => observer.disconnect();
  }, [active]);
  return modal;
}

export default function Toast() {
  const toasts = useToasts();
  const { removeToast, pauseToast, resumeToast } = useToast();
  const modal = useOpenModal(toasts.length > 0);

  const getIcon = (type: string) => {
    switch (type) {
      case 'success':
        return <CheckCircle className="w-5 h-5" aria-hidden="true" />;
      case 'error':
        return <AlertCircle className="w-5 h-5" aria-hidden="true" />;
      case 'warning':
        return <AlertTriangle className="w-5 h-5" aria-hidden="true" />;
      default:
        return <Info className="w-5 h-5" aria-hidden="true" />;
    }
  };

  const getColorClasses = (type: string) => {
    switch (type) {
      case 'success':
        return 'text-accent-green border-accent-green/30';
      case 'error':
        return 'text-[var(--color-text-danger)] border-accent-coral/30';
      case 'warning':
        return 'text-accent-amber border-accent-amber/30';
      default:
        return 'text-accent-aqua border-accent-aqua/30';
    }
  };

  // Portalled to body, beside the Radix portals, so a modal's aria-hidden on #root does not hide it.
  // Inside an open modal it sits at the end of the dialog (sticky), because a transformed dialog would break `fixed`.
  if (toasts.length === 0) return null;
  return createPortal(
    <div role="region" aria-label="Notifications" className={modal ? 'sticky bottom-0 z-10 mt-2 flex flex-col gap-2' : 'fixed bottom-[calc(var(--bottom-nav-h,0px)+var(--sticky-bar-h,0px)+var(--update-bar-h,0px)+16px+env(safe-area-inset-bottom,0px))] right-[calc(1rem+var(--nav-rail-w,0px))] left-4 z-[var(--z-toast)] flex flex-col gap-2 pointer-events-none sm:left-auto sm:max-w-sm'}>
      {toasts.map((t) => {
        return (
          <div
            key={t.id}
            className={cn(
              'p-4 rounded-xl border bg-bg-secondary flex-between gap-3 pointer-events-auto',
              t.leaving ? 'toast-leave' : 'toast-enter',
              getColorClasses(t.type),
            )}
            // An undo toast must not outlive its pending action's own timer, which
            // hover/focus cannot pause; so only plain toasts pause.
            onMouseEnter={t.onUndo ? undefined : () => pauseToast(t.id, 'hover')}
            onMouseLeave={t.onUndo ? undefined : () => resumeToast(t.id, 'hover')}
            onFocus={t.onUndo ? undefined : () => pauseToast(t.id, 'focus')}
            onBlur={t.onUndo ? undefined : () => resumeToast(t.id, 'focus')}
          >
            <div className="flex gap-3 items-start flex-1 min-w-0">
              {getIcon(t.type)}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium break-words">{t.message}</p>
              </div>
            </div>

            {t.onUndo && (
              <button
                type="button"
                onClick={() => {
                  // The leaving toast stays mounted for TOAST_EXIT_MS; a second Enter must not undo twice.
                  if (t.leaving) return;
                  t.onUndo?.();
                  removeToast(t.id);
                }}
                aria-label={`Undo: ${t.message}`}
                aria-keyshortcuts="Control+Z Meta+Z"
                className="text-sm font-semibold underline-offset-2 hover:underline inline-flex items-center gap-1 min-h-11 min-w-11 px-2 flex-shrink-0"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                Undo
              </button>
            )}

            <button
              type="button"
              onClick={() => removeToast(t.id)}
              className="p-1 hover:bg-[var(--color-overlay-3)] rounded transition-colors flex-shrink-0 min-h-11 min-w-11 inline-flex items-center justify-center"
              aria-label={`Dismiss: ${t.message}`}
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>,
    modal ?? document.body,
  );
}
