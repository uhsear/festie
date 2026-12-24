import { useCallback, useRef } from 'react';
import { COPY } from '../constants/copy';
import { useFestivalStore, selectMyPicks } from '../stores/festivalStore';
import type { FestivalSet, Priority } from '../types/domain';
import { crewPickAddedMessage } from '../utils/crewPickAdded';
import { UNDO_WINDOW_MS } from '../utils/crewWrites';
import { resolveFestivalTimeZone } from '../utils/festivalTime';
import type { UndoNotifier } from './useUndoableRemove';

/** Gets the raw error, because each platform maps it to a sentence in its own toast. */
type CrewPickNotifier = Pick<UndoNotifier, 'undo'> & { error: (err: unknown, fallback: string) => void };

interface CrewPickAddHandlers {
  /** The user tapped Undo; runs before the pick is removed. */
  onUndo?: () => void;
  /** The add or its undo failed; runs before the error toast. */
  onFailed?: () => void;
}

/**
 * Add a crewmate's pick to your own: names the sets it clashes with, offers Undo
 * and reports a failed save or undo. Resolves to false when the pick was not saved.
 */
export function useCrewPickAdd(
  notify: CrewPickNotifier,
  failMessage: string = COPY.crewPickAdded.failed,
): (set: FestivalSet, priority: Priority, handlers?: CrewPickAddHandlers) => Promise<boolean> {
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  return useCallback(
    async (set, priority, { onUndo, onFailed } = {}) => {
      const store = useFestivalStore.getState();
      const festival = store.currentFestival;
      if (!festival) return false;
      // savePick is optimistic, so the message is built from the picks as they are before it.
      const message = crewPickAddedMessage({
        set,
        priority,
        sets: store.sets ?? [],
        myPicks: selectMyPicks(store) ?? {},
        days: store.days ?? [],
        timeZone: resolveFestivalTimeZone(festival),
        stages: store.stages,
        b2bSeparator: festival.b2bSeparator,
      });
      const undo = async () => {
        onUndo?.();
        try {
          await useFestivalStore.getState().removePick(festival.id, set.id);
        } catch (err) {
          onFailed?.();
          notifyRef.current.error(err, COPY.crewPickAdded.undoFailed);
        }
      };
      notifyRef.current.undo(message, () => void undo(), UNDO_WINDOW_MS);
      try {
        await store.savePick({ festivalId: festival.id, setId: set.id, priority });
        return true;
      } catch (err) {
        onFailed?.();
        notifyRef.current.error(err, failMessage);
        return false;
      }
    },
    [failMessage],
  );
}
