import { createPortal } from 'react-dom';
import React, { createContext, useContext, useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { onSignedOutNotice } from '@festie/shared/services';
import { UNDO_WINDOW_MS } from '@festie/shared/utils';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface Toast {
  id: string;
  message: string;
  type: ToastType;
  duration?: number;
  onUndo?: () => void;
  /** When it was raised, so Ctrl/Cmd+Z in a text field can tell whether the user typed after it. */
  createdAt?: number;
  /** Set by removeToast while the exit animation plays. */
  leaving?: boolean;
}

interface ToastContextType {
  toasts: Toast[];
  toast: (message: string, type: ToastType, duration?: number) => void;
  toastUndo: (message: string, onUndo: () => void, duration?: number) => void;
  /** Show a plain-sentence error toast for a thrown value (5 s: a sentence needs longer than 3 s to read). */
  toastError: (err: unknown, fallback: string) => void;
  removeToast: (id: string) => void;
  /** `source` lets hover and focus hold a toast independently; it resumes only when none is left. */
  pauseToast: (id: string, source?: string) => void;
  resumeToast: (id: string, source?: string) => void;
}

/** Spoken after an undo toast's message so a keyboard or screen-reader user knows how to undo it. */
const UNDO_SHORTCUT_HINT = 'Press Control or Command Z to undo.';

/** True when Ctrl/Cmd+Z should stay with the focused control (text undo, editable regions). */
function isTextEditingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

/** Most toasts on screen at once. Undo toasts may exceed it: evicting one strands a delete that is still pending. */
const MAX_TOASTS = 3;

/** Appends `next`, evicting the oldest plain toasts beyond the cap. Returns the new list and the evicted ids. */
export function capToasts(prev: Toast[], next: Toast): { list: Toast[]; evicted: string[] } {
  const list = [...prev, next];
  const evicted: string[] = [];
  while (list.length > MAX_TOASTS) {
    const idx = list.findIndex((t) => !t.onUndo);
    if (idx === -1 || list[idx] === next) break;
    evicted.push(list.splice(idx, 1)[0]!.id);
  }
  return { list, evicted };
}

/** Matches the .toast-leave animation length (--duration-fast) in animations.css. */
const TOAST_EXIT_MS = 120;

const ToastContext = createContext<ToastContextType | undefined>(undefined);

interface ToastTimer {
  timeoutId: ReturnType<typeof setTimeout>;
  startedAt: number;
  remaining: number;
  holds: Set<string>;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef<Map<string, ToastTimer>>(new Map());
  const [announcement, setAnnouncement] = useState({ polite: '', assertive: '' });

  // The visible toast has no live role (a live region inserted with its text is often missed), so the
  // message goes into a persistent region. Clearing first, then setting next frame, re-announces repeats.
  const announce = useCallback((message: string, type: ToastType) => {
    const region = type === 'error' || type === 'warning' ? 'assertive' : 'polite';
    setAnnouncement((prev) => ({ ...prev, [region]: '' }));
    requestAnimationFrame(() => setAnnouncement((prev) => ({ ...prev, [region]: message })));
  }, []);

  const clearTimer = useCallback((id: string) => {
    const t = timers.current.get(id);
    if (t) {
      clearTimeout(t.timeoutId);
      timers.current.delete(id);
    }
  }, []);

  const removeToast = useCallback(
    (id: string) => {
      clearTimer(id);
      setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
      setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), TOAST_EXIT_MS);
    },
    [clearTimer],
  );

  const scheduleRemoval = useCallback(
    (id: string, duration: number) => {
      const timeoutId = setTimeout(() => removeToast(id), duration);
      timers.current.set(id, { timeoutId, startedAt: Date.now(), remaining: duration, holds: new Set() });
    },
    [removeToast],
  );

  const pauseToast = useCallback((id: string, source = 'hover') => {
    const t = timers.current.get(id);
    if (!t) return;
    const alreadyPaused = t.holds.size > 0;
    t.holds.add(source);
    if (alreadyPaused) return;
    clearTimeout(t.timeoutId);
    const elapsed = Date.now() - t.startedAt;
    t.remaining = Math.max(0, t.remaining - elapsed);
  }, []);

  const resumeToast = useCallback(
    (id: string, source = 'hover') => {
      const t = timers.current.get(id);
      if (!t || !t.holds.delete(source) || t.holds.size > 0) return;
      clearTimeout(t.timeoutId);
      t.startedAt = Date.now();
      t.timeoutId = setTimeout(() => removeToast(id), t.remaining);
    },
    [removeToast],
  );

  const toast = useCallback(
    (message: string, type: ToastType = 'info', duration?: number) => {
      // A sentence about a failure needs longer than 3 s to read; matches the mobile store.
      duration ??= type === 'error' || type === 'warning' ? 5000 : 3000;
      const id = `${Date.now()}-${Math.random()}`;
      const newToast: Toast = { id, message, type, duration, createdAt: Date.now() };

      setToasts((prev) => {
        const { list, evicted } = capToasts(prev, newToast);
        evicted.forEach(clearTimer); // an evicted toast must not leave its timer behind
        return list;
      });
      announce(message, type);

      if (duration > 0) {
        scheduleRemoval(id, duration);
      }
    },
    [scheduleRemoval, announce, clearTimer],
  );

  const toastUndo = useCallback(
    (message: string, onUndo: () => void, duration = UNDO_WINDOW_MS) => {
      const id = `${Date.now()}-${Math.random()}`;
      const newToast: Toast = { id, message, type: 'info', duration, onUndo, createdAt: Date.now() };

      setToasts((prev) => {
        const { list, evicted } = capToasts(prev, newToast);
        evicted.forEach(clearTimer);
        return list;
      });
      announce(`${message}. ${UNDO_SHORTCUT_HINT}`, 'info');

      if (duration > 0) {
        scheduleRemoval(id, duration);
      }
    },
    [scheduleRemoval, announce, clearTimer],
  );

  const toastError = useCallback(
    (err: unknown, fallback: string) => toast(mapErrorToUserMessage(err, fallback), 'error', 5000),
    [toast],
  );

  useEffect(() => onSignedOutNotice((message) => toast(message, 'info', 6000)), [toast]);

  // Ctrl/Cmd+Z fires the newest Undo toast, so a keyboard user need not Tab to a toast that is the
  // last stop in the page. A text field keeps its own undo, unless the user has not typed since the toast.
  const toastsRef = useRef(toasts);
  useEffect(() => {
    toastsRef.current = toasts;
  }, [toasts]);
  const lastInputAt = useRef(0);
  useEffect(() => {
    const onInput = () => {
      lastInputAt.current = Date.now();
    };
    window.addEventListener('input', onInput, true);
    return () => window.removeEventListener('input', onInput, true);
  }, []);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
      const latest = [...toastsRef.current].reverse().find((t) => t.onUndo && !t.leaving);
      if (!latest) return;
      if (isTextEditingTarget(e.target) && (latest.createdAt ?? 0) <= lastInputAt.current) return;
      e.preventDefault();
      latest.onUndo?.();
      removeToast(latest.id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [removeToast]);

  const value = useMemo(
    () => ({ toasts, toast, toastUndo, toastError, removeToast, pauseToast, resumeToast }),
    [toasts, toast, toastUndo, toastError, removeToast, pauseToast, resumeToast],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {createPortal(
        <>
          <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="toast-live-polite">
            {announcement.polite}
          </div>
          <div className="sr-only" role="alert" aria-live="assertive" aria-atomic="true" data-testid="toast-live-assertive">
            {announcement.assertive}
          </div>
        </>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return context;
}
