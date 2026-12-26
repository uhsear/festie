// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useEffect, useRef, useState } from 'react';
import { checkinErrorMessage, toSosPosition } from '@festie/shared/services';
import type { SosPosition } from '@festie/shared/services';
import { useCheckIn } from '@festie/shared/hooks';
import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';
import { CHECKIN_COPY, CHECKIN_DURATIONS } from '@festie/shared/constants';
import { fmtZonedClock, formatCountdown } from '@festie/shared/utils';
import { useToast } from '../../lib/toastContext';
import { useVisibleInterval } from '../../hooks/useVisibleInterval';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';

interface Props {
  crewId: string;
}

// Best-effort one-shot fix for the missed-timer SOS. Never blocks the start.
function oneShotPosition(): Promise<SosPosition | undefined> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve(undefined);
    // The timeout below starts only after the user answers the location prompt, so cap the whole wait.
    setTimeout(() => resolve(undefined), 10_000);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve(toSosPosition(pos)),
      () => resolve(undefined),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 },
    );
  });
}

/**
 * Check-in timer. The server holds the timer, so a dead phone still alerts the crew:
 * if the user does not tap "I'm OK" in time, the crew gets an SOS with the last location.
 */
export default function CheckInCard({ crewId }: Props) {
  const { toast } = useToast();
  const { checkin, busy, start, done } = useCheckIn(crewId);
  const [now, setNow] = useState(() => Date.now());
  const [asking, setAsking] = useState<(typeof CHECKIN_DURATIONS)[number] | null>(null);
  const [starting, setStarting] = useState(false);

  // Keeps "{n} min left" true. Same 30 s cadence as the share card.
  useEffect(() => {
    if (checkin) setNow(Date.now());
  }, [checkin]);
  useVisibleInterval(() => setNow(Date.now()), 30_000, !!checkin);

  // "I'm OK" goes away once the timer is off. The title in its place takes the focus, if nothing else has it.
  const finishing = useRef(false);
  const titleRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (checkin || !finishing.current) return;
    finishing.current = false;
    if (document.activeElement === document.body) titleRef.current?.focus();
  }, [checkin]);

  async function begin(minutes: number) {
    // Close first: an unanswered browser location prompt has no timeout and would lock the dialog.
    setAsking(null);
    setStarting(true);
    try {
      const position = await oneShotPosition();
      const timer = await start(minutes, position);
      if (!timer) return;
      toast(CHECKIN_COPY.started(fmtZonedClock(Date.parse(timer.dueAt))), 'success');
      // A live share to this crew gives the SOS its position, so then nothing is missing.
      const share = useLiveLocationStore.getState().shareIntent;
      if (!position && (share?.crewId !== crewId || share.paused)) toast(CHECKIN_COPY.noLocation, 'warning');
    } catch (err) {
      toast(checkinErrorMessage(err, 'start'), 'error');
    } finally {
      setStarting(false);
    }
  }

  async function finish() {
    finishing.current = true;
    try {
      const cleared = await done();
      toast(cleared ? CHECKIN_COPY.done : CHECKIN_COPY.ended, cleared ? 'success' : 'error');
    } catch (err) {
      finishing.current = false;
      toast(checkinErrorMessage(err, 'done'), 'error');
    }
  }

  const dueMs = checkin ? Date.parse(checkin.dueAt) : 0;

  return (
    <div className="@container rounded-xl border border-border bg-bg-card p-3 space-y-2" data-testid="checkin-card">
      {checkin ? (
        <>
          <p className="font-bold text-text-primary">{CHECKIN_COPY.activeTitle(fmtZonedClock(dueMs))}</p>
          <p className="text-sm text-text-secondary">
            {CHECKIN_COPY.activeBody(formatCountdown(Math.max(0, dueMs - now)))}
          </p>
          <Button onClick={finish} isLoading={busy} aria-label={CHECKIN_COPY.okA11y}>
            {CHECKIN_COPY.ok}
          </Button>
        </>
      ) : (
        <>
          <p ref={titleRef} tabIndex={-1} className="font-bold text-text-primary">
            {CHECKIN_COPY.title}
          </p>
          <p className="text-sm text-text-secondary">{CHECKIN_COPY.idleBody}</p>
          <div className="grid grid-cols-4 @max-[18.5rem]:grid-cols-2 gap-2" data-testid="checkin-presets">
            {CHECKIN_DURATIONS.map((d) => (
              <Button
                key={d.minutes}
                variant="secondary"
                size="sm"
                disabled={starting || busy}
                onClick={() => setAsking(d)}
                className="w-full !px-2"
              >
                {d.label}
              </Button>
            ))}
          </div>
        </>
      )}
      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => !open && setAsking(null)}
        title={asking ? CHECKIN_COPY.confirmTitle(asking.label) : ''}
        description={CHECKIN_COPY.confirmBody}
        confirmLabel={CHECKIN_COPY.confirmStart}
        cancelLabel={CHECKIN_COPY.confirmCancel}
        onConfirm={() => {
          if (asking) void begin(asking.minutes);
        }}
      />
    </div>
  );
}
