import { useCallback, useEffect, useRef, useState } from 'react';
import { finishCheckin, getCheckin, startCheckin, type CheckinState } from '../services/checkin';
import { isApiClientError } from '../services/errors';
import type { SosPosition } from '../services/sos';

// Waits between reads until one lands; the last one repeats.
const READ_RETRY_MS = [5_000, 15_000, 30_000, 60_000];

interface UseCheckIn {
  checkin: CheckinState | null;
  busy: boolean;
  /** Resolves to the server's timer. Throws on failure. Show `checkinErrorMessage(err, 'start')`. */
  start(minutes: number, position?: SosPosition): Promise<CheckinState | null>;
  /**
   * Resolves to `cleared`: `false` means the timer had already ended (the crew
   * got an SOS) or was stopped elsewhere. Throws on failure. Show `checkinErrorMessage(err, 'done')`.
   */
  done(): Promise<boolean>;
}

export function useCheckIn(crewId: string | null): UseCheckIn {
  const [checkin, setCheckin] = useState<CheckinState | null>(null);
  const [busy, setBusy] = useState(false);
  const crewRef = useRef(crewId);
  crewRef.current = crewId;
  // start() and done() bump this when they begin and when they succeed, so an older read is dropped.
  const seqRef = useRef(0);
  // True once a read, start() or done() has told us the server's state for this crew.
  const knownRef = useRef(false);

  // Without the timer the card cannot offer "I'm OK", and the crew gets a false SOS. So read until one lands.
  useEffect(() => {
    setCheckin(null);
    knownRef.current = false;
    if (!crewId) return;
    let cancelled = false;
    let warned = false;
    let attempt = 0;
    let retryId: ReturnType<typeof setTimeout> | undefined;

    const retryLater = () => {
      if (knownRef.current) return;
      retryId = setTimeout(load, READ_RETRY_MS[Math.min(attempt++, READ_RETRY_MS.length - 1)]);
    };
    const load = () => {
      if (knownRef.current) return;
      const seq = seqRef.current;
      getCheckin(crewId)
        .then((c) => {
          if (cancelled) return;
          if (seq !== seqRef.current) return retryLater();
          knownRef.current = true;
          setCheckin(c);
        })
        .catch((err) => {
          if (cancelled) return;
          if (!warned) console.warn('[useCheckIn] load failed; keeping current state', err);
          warned = true;
          // No longer in this crew: another read cannot succeed.
          if (isApiClientError(err) && err.status === 403) return;
          retryLater();
        });
    };
    load();

    return () => {
      cancelled = true;
      clearTimeout(retryId);
    };
  }, [crewId]);

  // The server fires the timer at dueAt and deletes it. Drop it here too, so the
  // card stops saying "1 min left" after the crew has been alerted.
  useEffect(() => {
    if (!checkin) return;
    const { dueAt } = checkin;
    const id = setTimeout(
      () => setCheckin((c) => (c?.dueAt === dueAt ? null : c)),
      Math.max(0, Date.parse(dueAt) - Date.now()),
    );
    return () => clearTimeout(id);
  }, [checkin]);

  const start = useCallback(
    async (minutes: number, position?: SosPosition) => {
      if (!crewId) return null;
      setBusy(true);
      seqRef.current++;
      try {
        const res = await startCheckin(crewId, { minutes, position });
        const next = { dueAt: res.dueAt, minutes: res.minutes };
        if (crewRef.current === crewId) {
          seqRef.current++;
          knownRef.current = true;
          setCheckin(next);
        }
        return next;
      } finally {
        setBusy(false);
      }
    },
    [crewId],
  );

  const done = useCallback(async () => {
    if (!crewId) return false;
    setBusy(true);
    seqRef.current++;
    try {
      const { cleared } = await finishCheckin(crewId);
      if (crewRef.current === crewId) {
        seqRef.current++;
        knownRef.current = true;
        setCheckin(null);
      }
      return cleared;
    } finally {
      setBusy(false);
    }
  }, [crewId]);

  return { checkin, busy, start, done };
}
