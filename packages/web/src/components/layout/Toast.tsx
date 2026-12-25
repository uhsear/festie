import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle, Info, AlertTriangle, X, RotateCcw } from 'lucide-react';
import { duration, easing } from '@festie/shared/tokens';
import { glideStack } from '../../lib/flip';
import { prefersReducedMotion } from '../../lib/reducedMotion';
import { useToast, useToasts, type Toast as ToastItem } from '../../lib/toastContext';
import { cn } from '../../lib/utils';

// data-toast-modal marks the card of a modal that is not from Radix: the element that holds its buttons and its focus.
const OPEN_MODAL = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [data-toast-modal]';

/** The newest open modal, or null. Its focus trap refuses focus outside its content. */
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

/**
 * How far the stack must rise so that it covers no button and no message box of a centred dialog: on a small phone it
 * would sit on Send SOS, or on the text the person is typing.
 * When no place is free, the later buttons win, because they are the actions: the stack may cover Close,
 * and to clear the lowest action it may even run off the top of the screen, oldest toast first.
 * Over a bottom sheet it rises above the whole sheet, or stays at rest when the sheet leaves no room.
 */
function liftOver(modal: HTMLElement | null, host: HTMLElement): number {
  const rest = window.innerHeight - parseFloat(getComputedStyle(host).bottom);
  // From lg up ui/Sheet is a centred panel, and the stack stays in its corner.
  if (modal?.matches('[data-sheet="card"]') && !window.matchMedia('(min-width: 1024px)').matches) {
    // Its height, not its rectangle, which moves while the sheet slides in or follows a finger.
    const above = window.innerHeight - modal.offsetHeight - 8;
    return above >= host.offsetHeight ? Math.max(0, rest - above) : 0;
  }
  if (!modal?.matches('.dialog-content, [data-toast-modal]')) return 0;
  const { left, right } = host.getBoundingClientRect();
  // The buttons of a dialog that scrolls count where they are once it is scrolled to its end.
  const toScroll = modal.scrollHeight - modal.clientHeight - modal.scrollTop;
  let bottom = rest;
  // Dialog.tsx and Onboarding.tsx put Close first.
  const [close, ...controls] = modal.querySelectorAll('button, textarea');
  for (const control of [...controls.reverse(), close]) {
    if (!control || control.closest('[data-toast-keys]')) continue;
    const box = control.getBoundingClientRect();
    const covered = box.left < right && box.right > left && box.top - toScroll < bottom && box.bottom - toScroll > bottom - host.offsetHeight;
    const above = box.top - toScroll - 8;
    if (covered && (above >= host.offsetHeight || (bottom === rest && control !== close))) bottom = above;
  }
  return rest - bottom;
}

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

interface ToastCardProps extends ComponentProps<'div'> {
  toast: ToastItem;
  /** -1 on the visible card while a modal is open: the copy inside the modal takes the keyboard. */
  tabIndex?: number;
}

function ToastCard({ toast: t, className, tabIndex, ...props }: ToastCardProps) {
  const { removeToast, pauseToast, resumeToast } = useToast();
  // A modal that closes takes its focused copy along without a blur, which would hold the toast for good.
  useEffect(() => () => resumeToast(t.id, 'focus'), [resumeToast, t.id]);

  return (
    <div
      {...props}
      className={cn('p-4 rounded-xl border bg-bg-secondary flex-between gap-3 pointer-events-auto', className, getColorClasses(t.type))}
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
          tabIndex={tabIndex}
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
        tabIndex={tabIndex}
        onClick={() => removeToast(t.id)}
        className="p-1 hover:bg-[var(--color-overlay-3)] rounded transition-colors flex-shrink-0 min-h-11 min-w-11 inline-flex items-center justify-center"
        aria-label={`Dismiss: ${t.message}`}
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Sideways movement that turns a press into a swipe. Below it, Undo and Dismiss still get their click. */
const SWIPE_SLOP_PX = 8;
const SWIPE_AWAY_PX = 80;
const FLICK_PX_PER_MS = 0.5;
/** The speed of a flick is read over the last movement only, so a finger that stops and lets go does not flick. */
const FLICK_WINDOW_MS = 100;

interface Swipe {
  pointerId: number;
  startX: number;
  /** Where the card was when the finger landed: a card on its way back is caught there. */
  cardX: number;
  /** 0 until the press becomes a swipe, then the slop to take off, so the card starts without a jump. */
  slop: number;
  recent: { x: number; at: number }[];
}

/** A card in the stack. A sideways swipe does what Dismiss does: it never runs Undo. */
function StackCard({ toast: t, tabIndex }: Pick<ToastCardProps, 'toast' | 'tabIndex'>) {
  const { removeToast, pauseToast, resumeToast } = useToast();
  const [sentTo, setSentTo] = useState<'left' | 'right'>();
  const swipe = useRef<Swipe | null>(null);
  const swiped = useRef(false);
  const comeBack = useRef<Animation | null>(null);

  const moveTo = (card: HTMLElement, x: number) => {
    card.style.translate = x ? `${x}px` : '';
    card.style.opacity = x ? `${Math.max(0, 1 - Math.abs(x) / card.offsetWidth)}` : '';
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (t.leaving || swipe.current || e.button !== 0) return;
    const card = e.currentTarget;
    swiped.current = false;
    const cardX = comeBack.current?.playState === 'running' ? parseFloat(getComputedStyle(card).translate) || 0 : 0;
    comeBack.current?.cancel();
    moveTo(card, cardX);
    swipe.current = { pointerId: e.pointerId, startX: e.clientX, cardX, slop: 0, recent: [] };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const s = swipe.current;
    if (s?.pointerId !== e.pointerId) return;
    // A mouse let go where the card could not hear it: end the press, or the next hover would drag the card.
    if (!e.buttons) return onPointerEnd(e);
    const moved = e.clientX - s.startX;
    if (!s.slop) {
      if (Math.abs(moved) < SWIPE_SLOP_PX) return;
      s.slop = Math.sign(moved) * SWIPE_SLOP_PX;
      swiped.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      if (!t.onUndo) pauseToast(t.id, 'swipe');
    }
    s.recent = [...s.recent.filter((p) => e.timeStamp - p.at < FLICK_WINDOW_MS), { x: e.clientX, at: e.timeStamp }];
    moveTo(e.currentTarget, s.cardX + moved - s.slop);
  };

  const onPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    const s = swipe.current;
    if (s?.pointerId !== e.pointerId) return;
    swipe.current = null;
    const card = e.currentTarget;
    const x = parseFloat(card.style.translate) || 0;
    if (t.leaving || (!x && !s.slop)) return;
    const moved = e.clientX - s.startX;
    const first = s.recent.find((p) => e.timeStamp - p.at < FLICK_WINDOW_MS);
    const speed = first && e.timeStamp > first.at ? (e.clientX - first.x) / (e.timeStamp - first.at) : 0;
    const flicked = Math.abs(speed) > FLICK_PX_PER_MS && speed * moved > 0;
    const still = prefersReducedMotion();
    const { opacity } = card.style;

    if (e.type === 'pointerup' && s.slop && (Math.abs(moved) > SWIPE_AWAY_PX || flicked)) {
      const direction = Math.sign(moved);
      card.animate?.(
        { opacity: [opacity, '0'], ...(still ? {} : { translate: [`${x}px`, `${x + direction * card.offsetWidth}px`] }) },
        { duration: duration.fast, easing: easing.out.css, fill: 'forwards' },
      );
      setSentTo(direction < 0 ? 'left' : 'right');
      removeToast(t.id);
      return;
    }
    moveTo(card, 0);
    if (!still && x) {
      comeBack.current = card.animate?.(
        { opacity: [opacity, '1'], translate: [`${x}px`, '0px'] },
        { duration: duration.med, easing: easing.out.css },
      );
    }
    resumeToast(t.id, 'swipe');
  };

  return (
    <ToastCard
      toast={t}
      tabIndex={tabIndex}
      data-sent-to={sentTo}
      className={cn('touch-pan-y select-none', sentTo ? 'pointer-events-none' : t.leaving ? 'toast-leave' : 'toast-enter')}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      // Before the slop the card has no capture, so a mouse that leaves it can be let go unheard.
      onPointerLeave={(e) => {
        if (!swipe.current?.slop) onPointerEnd(e);
      }}
      // A mouse that swipes from Undo and lets go over it still clicks in some browsers. A key press has detail 0.
      onClickCapture={(e) => {
        if (swiped.current && e.detail) e.stopPropagation();
      }}
    />
  );
}

/**
 * The toast stack. It stays in one place in body for as long as it has a toast, above any modal. While a modal is open
 * the stack is hidden from assistive tech, and a copy inside the modal, seen only on focus, keeps Undo and Dismiss in
 * reach of Tab and of a screen reader. While the copy shows, the stack does not.
 */
export default function Toast() {
  const toasts = useToasts();
  const modal = useOpenModal(toasts.length > 0);
  const hostRef = useRef<HTMLDivElement>(null);
  const places = useRef(new WeakMap<Element, number>());
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const lift = () => {
      host.style.translate = `0 ${-liftOver(modal, host)}px`;
    };
    lift();
    glideStack(host, places.current);
    if (!modal) return;
    // The invite sheet grows when its preview arrives, and each walkthrough step has its own height.
    const observer = new ResizeObserver(lift);
    observer.observe(modal);
    return () => observer.disconnect();
  }, [modal, toasts]);

  // Portalled to body, beside the Radix portals, so a modal's aria-hidden on #root does not hide it.
  if (toasts.length === 0) return null;
  return (
    <>
      {createPortal(
        <div
          ref={hostRef}
          role="region"
          aria-label="Notifications"
          data-toast-host
          // Radix hides only what is in body when the modal opens, so a later stack must hide itself.
          aria-hidden={modal ? true : undefined}
          className="fixed bottom-[calc(var(--bottom-nav-h,0px)+var(--sticky-bar-h,0px)+var(--update-bar-h,0px)+16px+env(safe-area-inset-bottom,0px))] right-[calc(1rem+var(--nav-rail-w,0px))] left-[max(1rem,env(safe-area-inset-left))] z-[var(--z-toast)] flex flex-col gap-2 pointer-events-none sm:left-auto sm:max-w-sm transition-[translate] duration-(--duration-med) ease-(--ease-standard) [body:has([data-toast-keys]:focus-within)_&]:invisible"
        >
          {toasts.map((t) => (
            <StackCard key={t.id} toast={t} tabIndex={modal ? -1 : undefined} />
          ))}
        </div>,
        document.body,
      )}
      {modal &&
        createPortal(
          // No height, and the :has() rule drops the space-y margin that a new last child gives the one before it,
          // so the modal keeps its size.
          <div role="group" aria-label="Notifications" data-toast-keys className="sticky bottom-0 z-20 h-0 w-full text-left [:where(:has(+&))]:mb-0">
            <div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 not-focus-within:sr-only">
              {toasts.map((t) => (
                <ToastCard key={t.id} toast={t} className="shadow-lg" />
              ))}
            </div>
          </div>,
          modal,
        )}
    </>
  );
}
