import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { duration, durationSpatial, spring } from '@festie/shared/tokens';
import { prefersReducedMotion } from '../lib/reducedMotion';
import { useHaptics } from './useHaptics';

const FRAME_MS = 1000 / 60;
/** Movement that turns a press into a drag. Below it a button in the sheet still gets its click. */
const DRAG_SLOP_PX = 8;
const FLICK_PX_PER_MS = 0.5;
/** The speed is read over the last movement only, so a slow pull that ends in a flick is a flick. */
const SPEED_WINDOW_MS = 80;
/** A finger that moved sends a place every frame, so a longer silence before it lets go is a stop. */
const STILL_MS = 40;
/** How far ahead a slower release looks for its resting place. */
const COAST_MS = 150;
/** Above its top resting place the sheet follows the finger at this share of the distance. */
const RESISTANCE = 0.2;
/** Start speed of a close without a throw, per px of the way: spring.touch then covers the way without a slow start. */
const PUSH_PER_MS = 0.015;
/** A smaller change of the visible height is a browser toolbar, not the software keyboard. */
const KEYBOARD_MIN_PX = 60;
const KEYBOARD_TOP_GAP_PX = 32;

/** A press here is not for a leaving sheet: a toast, the SOS button (SosDock), which it must never cover, or another open dialog. */
const NOT_CAUGHT_ON = '[data-toast-host], section[aria-label="SOS"], [role$="dialog"][data-state="open"]';

/** Safari shows an early place of the glide again between its last frame and `finish`. */
const HOLD_END = { fill: 'forwards' } as const;

const FULL = [1] as const;

interface SheetDragOptions {
  open: boolean;
  /** False from lg up, where a sheet is a card or a side panel and CSS moves it. */
  enabled: boolean;
  /** The resting places as shares of the window, lowest first. 1 is the sheet at its full height. */
  snapPoints?: readonly number[];
  snap?: number;
  onSnap?: (snap: number) => void;
  /** The sheet leaves as this runs, so the page is free at once. */
  onDismiss: () => void;
  /** The leaving sheet was caught: open it again without a remount. A parent that cannot lets it leave. */
  onCatch?: () => void;
}

interface Point {
  y: number;
  at: number;
}

interface Press {
  id: number;
  target: Element;
  startX: number;
  startY: number;
  /** Null until the press becomes a drag, then where the finger and the sheet were at that moment. */
  drag: { fingerY: number; sheetY: number } | null;
  trail: Point[];
}

/** The way spring.touch takes from `from` to `to`, in px, one place per frame. `speed` is in px per ms. */
export function springPath(from: number, to: number, speed: number): number[] {
  const { mass, stiffness, damping } = spring.touch;
  const decay = damping / (2 * mass);
  const omega = Math.sqrt(stiffness / mass - decay ** 2);
  const a = from - to;
  const b = (speed * 1000 + decay * a) / omega;
  const path: number[] = [];
  for (let t = FRAME_MS / 1000; Math.hypot(a, b) * Math.exp(-decay * t) > 0.5; t += FRAME_MS / 1000) {
    path.push(to + Math.exp(-decay * t) * (a * Math.cos(omega * t) + b * Math.sin(omega * t)));
  }
  return [...path, to];
}

/** Where a sheet let go at `y` comes to rest: a flick goes to the next place in its direction, the rest to the nearest. */
export function pickRest(y: number, speed: number, rests: number[]): number {
  const flicked = Math.abs(speed) > FLICK_PX_PER_MS;
  const ahead = flicked ? rests.filter((rest) => (speed > 0 ? rest > y : rest < y)) : [];
  const aim = flicked ? y : y + speed * COAST_MS;
  return (ahead.length ? ahead : rests).reduce((best, rest) => (Math.abs(rest - aim) < Math.abs(best - aim) ? rest : best));
}

/** Speed in px per ms over the end of a drag. A finger that stopped before it let go has none. */
export function releaseSpeed(trail: Point[], now: number): number {
  const recent = trail.filter((p) => now - p.at <= SPEED_WINDOW_MS);
  const [first, last] = [recent[0], recent.at(-1)];
  if (!first || !last || last.at === first.at || now - last.at > STILL_MS) return 0;
  return (last.y - first.y) / (last.at - first.at);
}

const isScrolled = (from: Element, sheet: Element) => {
  for (let el: Element | null = from; el && el !== sheet; el = el.parentElement) if (el.scrollTop > 0) return true;
  return false;
};

/** A mouse let go over a button after a drag still clicks it in some browsers. */
function swallowClick() {
  const swallow = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener('click', swallow, true);
  setTimeout(() => window.removeEventListener('click', swallow, true));
}

type Latest = Required<Omit<SheetDragOptions, 'enabled' | 'onCatch'>> &
  Pick<SheetDragOptions, 'onCatch'> & { onGone: () => void; onNewSnap: () => void };

/** Moves one mounted sheet. All places are px below the top of its box, so 0 is the full height. */
function attachSheet(sheet: HTMLElement, scrim: () => HTMLElement | null, latest: { readonly current: Latest }) {
  /** Where the sheet is, or during a glide where the glide ends. */
  let y = 0;
  let glides: Animation[] = [];
  let press: Press | null = null;

  const restOf = (snap: number) => (1 - snap) * window.innerHeight;
  const closedY = () => window.innerHeight - sheet.offsetTop;
  const goal = () => (latest.current.open ? restOf(latest.current.snap) : closedY());

  /** The scrim is fully lit from the lowest resting place up. */
  const scrimAt = () => {
    const closed = closedY();
    const lit = closed - restOf(latest.current.snapPoints[0]!);
    return (at: number) => Math.min(1, Math.max(0, (closed - at) / lit));
  };

  const draw = (at: number) => {
    y = at;
    sheet.style.translate = `0px ${at}px`;
    const el = scrim();
    if (el) el.style.opacity = `${scrimAt()(at)}`;
  };

  /** Ends a glide where the eye sees the sheet. */
  const stop = () => {
    const at = glides.length ? parseFloat(getComputedStyle(sheet).translate.split(' ')[1] ?? '0') : y;
    for (const glide of glides) glide.cancel();
    glides = [];
    draw(at);
  };

  const settled = () => {
    // The glide holds a closed sheet off screen until it unmounts.
    if (!latest.current.open) return latest.current.onGone();
    stop();
    // The window changed size on the way, or the parent kept a dismissed sheet open.
    if (Math.abs(goal() - y) > 1) glideTo(goal(), 0);
    else draw(goal());
  };

  const glideTo = (to: number, speed: number, ms?: number) => {
    stop();
    const from = y;
    const closing = to >= closedY();
    const dim = scrimAt();
    draw(to);
    const el = scrim();
    if (prefersReducedMotion()) {
      if (el) glides = [el.animate({ opacity: [dim(from), dim(to)] }, { ...HOLD_END, duration: duration.fast })];
    } else {
      let path = springPath(from, to, speed);
      if (closing) path = [...path.slice(0, path.findIndex((at) => at >= to)), to];
      // The path starts one frame in, or the first frame after the finger leaves would stand still.
      const timing = { ...HOLD_END, duration: ms ?? (path.length - 1) * FRAME_MS };
      glides = [sheet.animate({ translate: path.map((at) => `0px ${at}px`) }, timing)];
      if (el) glides.push(el.animate({ opacity: path.map(dim) }, timing));
    }
    if (glides[0]) glides[0].onfinish = settled;
    else settled();
  };

  /** Takes a still sheet to its place. A closed one goes even when it is there already, because the end of the glide unmounts it. */
  const settle = () => {
    if (!latest.current.open) glideTo(goal(), PUSH_PER_MS * (goal() - y), durationSpatial.med);
    else if (goal() !== y) glideTo(goal(), 0);
  };

  /** The parent changed `open` or `snap`. */
  const follow = () => {
    if (press?.drag && latest.current.open) return;
    press = null;
    // A release already started this glide.
    if (glides.length && goal() === y) return;
    stop();
    settle();
  };

  const canDrag = ({ target, startX, startY }: Press, x: number, fingerY: number) => {
    if (Math.abs(x - startX) > Math.abs(fingerY - startY)) return false;
    const selection = getSelection();
    if (selection && !selection.isCollapsed && sheet.contains(selection.anchorNode)) return false;
    // Away from its top resting place the sheet moves first. There, only a pull down on unscrolled content moves it.
    if (Math.abs(y) > 1 || !target.closest('[data-sheet-body]')) return true;
    return fingerY > startY && !isScrolled(target, sheet);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (press || e.button !== 0 || !(e.target instanceof Element)) return;
    const { target } = e;
    const { open } = latest.current;
    // A leaving sheet lets taps through to the page, so the page hears the press that catches it.
    const onSheet = open ? sheet.contains(target) : e.clientY > sheet.getBoundingClientRect().top && !target.closest(NOT_CAUGHT_ON);
    if (!onSheet || target.closest(e.pointerType === 'mouse' ? 'select, input, textarea' : 'select, input[type="range"]')) return;
    press = { id: e.pointerId, target, startX: e.clientX, startY: e.clientY, drag: null, trail: [{ y: e.clientY, at: e.timeStamp }] };
    if (glides.length) stop();
  };

  const letGo = () => {
    press = null;
    if (!glides.length) settle();
  };

  const startDrag = (e: PointerEvent, p: Press) => {
    stop();
    p.drag = { fingerY: e.clientY, sheetY: y < 0 ? y / RESISTANCE : y };
    sheet.setPointerCapture(e.pointerId);
    if (latest.current.open) return;
    // In one render with the parent's own update, so the opening counter sees no reopen and keeps this mount.
    flushSync(() => latest.current.onCatch?.());
    if (!latest.current.open) letGo();
  };

  const onPointerMove = (e: PointerEvent) => {
    if (press?.id !== e.pointerId) return;
    // A mouse let go outside the window.
    if (!e.buttons) return onPointerEnd(e);
    if (!press.drag) {
      if (Math.hypot(e.clientX - press.startX, e.clientY - press.startY) < DRAG_SLOP_PX) return;
      if (!canDrag(press, e.clientX, e.clientY)) return letGo();
      startDrag(e, press);
    }
    if (!press?.drag) return;
    press.trail = [...press.trail.filter((p) => e.timeStamp - p.at <= SPEED_WINDOW_MS), { y: e.clientY, at: e.timeStamp }];
    const at = press.drag.sheetY + e.clientY - press.drag.fingerY;
    draw(at < 0 ? at * RESISTANCE : at);
  };

  const onPointerEnd = (e: PointerEvent) => {
    if (press?.id !== e.pointerId) return;
    const { drag, trail } = press;
    if (!drag) return letGo();
    press = null;
    swallowClick();
    const { snapPoints, snap, onSnap, onNewSnap, onDismiss } = latest.current;
    const speed = e.type === 'pointercancel' ? 0 : releaseSpeed(trail, e.timeStamp);
    const rests = snapPoints.map(restOf);
    const to = pickRest(y, speed, [...rests, closedY()]);
    glideTo(to, speed);
    const next = snapPoints[rests.indexOf(to)];
    if (next === undefined) onDismiss();
    else if (next !== snap) {
      onNewSnap();
      onSnap(next);
    }
  };

  // Once the browser starts a scroll it takes the pointer away, so the first move decides.
  const onTouchMove = (e: TouchEvent) => {
    const touch = e.touches[0];
    if (!press || !touch || e.touches.length > 1 || !e.cancelable) return;
    if (press.drag || canDrag(press, touch.clientX, touch.clientY)) e.preventDefault();
  };

  const onResize = () => {
    if (latest.current.open && !press && !glides.length) draw(goal());
  };

  /** The software keyboard covers the page instead of resizing it, so a sheet with the caret in it stands on the keyboard. */
  const view = window.visualViewport;
  const onKeyboard = () => {
    const field = document.activeElement;
    const covered = view && view.scale === 1 ? window.innerHeight - view.height - view.offsetTop : 0;
    const typing = covered > KEYBOARD_MIN_PX && field !== sheet && sheet.contains(field);
    sheet.style.bottom = typing ? `${covered}px` : '';
    sheet.style.maxHeight = typing ? `${view!.height - KEYBOARD_TOP_GAP_PX}px` : '';
    if (typing) field!.scrollIntoView({ block: 'nearest' });
  };

  const listeners = new AbortController();
  const { signal } = listeners;
  window.addEventListener('pointerdown', onPointerDown, { capture: true, signal });
  window.addEventListener('pointermove', onPointerMove, { signal });
  window.addEventListener('pointerup', onPointerEnd, { signal });
  window.addEventListener('pointercancel', onPointerEnd, { signal });
  window.addEventListener('touchmove', onTouchMove, { capture: true, passive: false, signal });
  window.addEventListener('resize', onResize, { signal });
  view?.addEventListener('resize', onKeyboard, { signal });
  view?.addEventListener('scroll', onKeyboard, { signal });

  draw(closedY());
  return {
    follow,
    detach: () => {
      listeners.abort();
      for (const glide of glides) glide.cancel();
      Object.assign(sheet.style, { translate: '', bottom: '', maxHeight: '' });
      const el = scrim();
      if (el) el.style.opacity = '';
    },
  };
}

/**
 * The movement of a bottom sheet built on Radix Dialog: it can be caught at any moment, also on its way in or out,
 * follows the finger, and leaves at the speed of the throw. Give Portal `forceMount`, Overlay `overlayRef` and
 * `data-sheet-overlay`, Content `contentRef` and `data-sheet`, and its scroll area `data-sheet-body`.
 * The glides are Web Animations, so a busy page does not make them stutter.
 */
export function useSheetDrag({ open, enabled, snapPoints = FULL, snap = 1, onSnap = () => {}, onDismiss, onCatch }: SheetDragOptions) {
  const [sheet, contentRef] = useState<HTMLElement | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  // Radix would drop a closed sheet at once: it waits for CSS animations only.
  const [mounted, setMounted] = useState(open);
  if (mounted !== open && (open || !enabled)) setMounted(open);
  const { select } = useHaptics();

  const latest = useRef<Latest>(null!);
  useLayoutEffect(() => {
    latest.current = { open, snapPoints, snap, onSnap, onDismiss, onCatch, onNewSnap: select, onGone: () => setMounted(false) };
  });

  const motion = useRef<ReturnType<typeof attachSheet> | null>(null);
  useLayoutEffect(() => {
    if (!sheet || !enabled) return;
    const attached = attachSheet(sheet, () => overlayRef.current, latest);
    motion.current = attached;
    return () => {
      motion.current = null;
      attached.detach();
    };
  }, [sheet, enabled]);
  useLayoutEffect(() => motion.current?.follow(), [sheet, enabled, open, snap]);

  return { sheet, contentRef, overlayRef, forceMount: (enabled && mounted) || undefined };
}
