// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useEffect, useId, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { AlertCircle } from 'lucide-react';
import { raiseSos, updateSosLocation, sosErrorMessage } from '@festie/shared';
import { toSosPosition } from '@festie/shared/services';
import { SOS_CONTROL } from '@festie/shared/constants';
import type { SosPosition } from '@festie/shared/services';
import { useSosCrew } from '@festie/shared/hooks/useSosCrew';
import { useToast } from '../../lib/toastContext';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import Textarea from '../ui/Textarea';

interface Props {
  crewId: string;
  /** A friend needs help: a red ring beats three times, then stands still (a static ring under reduced motion). */
  alerting?: boolean;
}

const HINT_MS = 2500;
// The ring is drawn on a 64 grid inside the 56px button: this stroke is 4px on screen.
const RING_STROKE = (4 * 64) / 56;
const RING_R = 32 - RING_STROKE / 2;
const RING_LENGTH = 2 * Math.PI * RING_R;

// Best-effort one-shot fix so the crew can actually find the person. The SOS is sent
// first and the fix follows as a location update (owner decision R4-124), so this never
// delays the raise. The whole wait is capped at SOS_FIX_BUDGET_MS, because the
// geolocation timeout only starts after the permission prompt is answered.
const SOS_FIX_BUDGET_MS = 4_000;
const SOS_MESSAGE_MAX = 280;
function oneShotPosition(): Promise<SosPosition | undefined> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve(undefined);
    const budget = setTimeout(() => resolve(undefined), SOS_FIX_BUDGET_MS);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(budget);
        resolve(toSosPosition(pos));
      },
      () => {
        clearTimeout(budget);
        resolve(undefined);
      },
      { enableHighAccuracy: true, maximumAge: 60_000, timeout: SOS_FIX_BUDGET_MS },
    );
  });
}

/**
 * The one SOS raise control: a round press-and-hold button + confirm dialog + optional message.
 * A pointer press fills the ring and opens the dialog after SOS_CONTROL.holdMs. A click that
 * the keyboard or a screen reader makes (detail 0), or a short press by a pointer that is
 * not a mouse or touch (voice, switch), opens the same dialog at once.
 * SOS is HTTP and online-only (never queued), so a failed raise tells the user
 * to reach their crew another way instead of silently queueing a stale rescue.
 */
export default function SosRaiseButton({ crewId, alerting = false }: Props) {
  const { toast, removeToast } = useToast();
  const crew = useSosCrew(crewId);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  // Reactively track prefers-reduced-motion so the ring class stays in sync
  // even if the OS setting changes while the button is mounted.
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [holding, setHolding] = useState(false);
  const [hint, setHint] = useState(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const opened = useRef(false);
  const pressType = useRef('');
  const failToast = useRef<string | void>(undefined);
  const describedBy = useId();
  const messageCountId = useId();
  const messageId = useId();

  useEffect(() => () => clearTimeout(holdTimer.current), []);
  useEffect(() => {
    if (!hint) return;
    const id = setTimeout(() => setHint(false), HINT_MS);
    return () => clearTimeout(id);
  }, [hint]);

  function startHold(e: PointerEvent<HTMLButtonElement>) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    opened.current = false;
    pressType.current = e.pointerType;
    setHolding(true);
    holdTimer.current = setTimeout(() => {
      opened.current = true;
      setHolding(false);
      setOpen(true);
    }, SOS_CONTROL.holdMs);
  }

  function cancelHold() {
    clearTimeout(holdTimer.current);
    setHolding(false);
  }

  function onTriggerClick(e: MouseEvent<HTMLButtonElement>) {
    // Keyboard and screen-reader activation click with detail 0: no hold needed.
    if (e.detail === 0) return setOpen(true);
    // Voice, switch and dictation clicks fire pointerdown and click together, so a press
    // released before holdMs by a pointer that is not a mouse or touch opens the dialog (WCAG 2.5.1).
    if (!opened.current && pressType.current !== 'mouse' && pressType.current !== 'touch') {
      return setOpen(true);
    }
    // A mouse or touch press released early only explains the hold.
    if (!opened.current) setHint(true);
    opened.current = false;
  }

  // Same honesty as mobile: without a fix the crew was alerted but cannot see where.
  async function addLocation() {
    const position = await oneShotPosition();
    if (!position) {
      toast('SOS sent without your location. Your crew was alerted; tell them where you are.', 'warning');
      return;
    }
    try {
      await updateSosLocation(crewId, position);
      toast(SOS_CONTROL.locationAddedToast, 'success');
    } catch {
      toast('SOS sent without your location. Your crew was alerted; tell them where you are.', 'warning');
    }
  }

  function showFailure(err: unknown) {
    failToast.current = toast(sosErrorMessage(err, 'send'), 'error');
  }

  async function send() {
    if (busy) return;
    setBusy(true);
    // The notice of the last failed try must not stand beside the result of this one.
    if (failToast.current) removeToast(failToast.current);
    try {
      const text = message.trim();
      const result = await raiseSos(crewId, text ? { message: text } : {});
      if (result === 'active') toast(SOS_CONTROL.alreadyActiveToast, 'warning');
      else toast('SOS sent. Adding your location…', 'success');
      setOpen(false);
      setMessage('');
      void addLocation();
    } catch (err) {
      showFailure(err);
    } finally {
      setBusy(false);
    }
  }

  // The three beats run over the still ring, which stays when they end. Whole names: Tailwind finds no class that touches a `${`.
  const ring = alerting ? (reducedMotion ? ' sos-fab-static-ring' : ' sos-fab-static-ring sos-fab-alerting') : '';

  return (
    <>
      <span className="relative inline-flex flex-col items-end gap-2">
        {/* Always mounted so screen readers register the live region before the text arrives. */}
        <span
          role="status"
          className={
            hint
              ? 'absolute bottom-full right-0 mb-2 lg:bottom-auto lg:top-full lg:mb-0 lg:mt-2 whitespace-nowrap rounded border border-border-edge bg-bg-card px-3 py-2 text-sm font-semibold text-text-primary'
              : 'sr-only'
          }
        >
          {hint ? SOS_CONTROL.tapHint : ''}
        </span>
        <button
          type="button"
          data-testid="sos-control"
          aria-label={SOS_CONTROL.name}
          aria-describedby={describedBy}
          aria-busy={busy || undefined}
          onPointerDown={startHold}
          onPointerUp={cancelHold}
          onPointerCancel={cancelHold}
          onPointerLeave={cancelHold}
          onContextMenu={(e) => e.preventDefault()}
          onClick={onTriggerClick}
          className={`relative flex size-14 select-none touch-none flex-col items-center justify-center rounded-full bg-accent-coral-strong text-text-on-accent hover:bg-[var(--color-accent-coral-strong-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text-primary${ring}`}
        >
          <svg className="pointer-events-none absolute inset-0 -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
            <circle
              cx="32"
              cy="32"
              r={RING_R}
              fill="none"
              stroke="currentColor"
              strokeWidth={RING_STROKE}
              strokeDasharray={RING_LENGTH}
              strokeDashoffset={holding ? 0 : RING_LENGTH}
              // Fills with the hold. Let go too soon and it runs back at once.
              style={{
                transition: reducedMotion
                  ? 'none'
                  : `stroke-dashoffset ${holding ? `${SOS_CONTROL.holdMs}ms linear` : 'var(--duration-fast) var(--ease-out)'}`,
              }}
            />
          </svg>
          <AlertCircle className="h-5 w-5" aria-hidden="true" />
          <span className="type-label font-bold leading-none" aria-hidden="true">
            SOS
          </span>
        </button>
        <span id={describedBy} className="sr-only">
          {SOS_CONTROL.hint}
        </span>
      </span>

      <Dialog
        open={open}
        onOpenChange={(o) => !busy && setOpen(o)}
        icon={<AlertCircle className="w-5 h-5 shrink-0 text-accent-coral" aria-hidden="true" />}
        title={SOS_CONTROL.confirmTitle(crew)}
        description={SOS_CONTROL.confirmBody}
        closeDisabled={busy}
      >
        <label htmlFor={messageId} className="block text-sm font-medium text-text-primary">
          Message (optional)
        </label>
        <Textarea
          id={messageId}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Optional: what's happening? (e.g. 'Lost near Main Stage')"
          maxLength={SOS_MESSAGE_MAX}
          rows={3}
          disabled={busy}
          aria-describedby={messageCountId}
          className="resize-none"
        />
        <p id={messageCountId} className="-mt-1 text-xs text-text-muted">
          {SOS_MESSAGE_MAX - message.length} characters left
        </p>

        {/* A long crew name puts Send on its own row. */}
        <div className="flex flex-wrap gap-2">
          <RadixDialog.Close asChild>
            <Button variant="secondary" type="button" className="flex-auto min-h-11" disabled={busy}>
              Cancel
            </Button>
          </RadixDialog.Close>
          <Button type="button" variant="danger" onClick={send} isLoading={busy} className="flex-auto min-w-0 min-h-11 wrap-anywhere">
            {busy ? 'Sending…' : <span className="min-w-0">{SOS_CONTROL.confirmSend(crew)}</span>}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
