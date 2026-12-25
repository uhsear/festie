import { useCallback, useMemo } from 'react';
import { useFestivalStore, selectMyPicks } from '../stores/festivalStore';
import { COPY } from '../constants/copy';
import { catchInsteadOption, planCatchInstead, type CatchInstead } from '../utils/alsoPlays';
import type { Priority } from '../types/domain';
import { usePickActions } from './usePicks';
import { resolveFestivalTimeZone } from '../utils/festivalTime';
import type { ConflictGroup } from '../utils/pickConflicts';
import {
  buildSplitPlan,
  invertChange,
  planClearSplit,
  planKeep,
  planSplit,
  savedSplitPlan,
  type ClashChange,
  type SplitContext,
  type SplitPlan,
} from '../utils/clashPlan';

const EMPTY_PICKS: Record<string, Priority> = {};
const UNKNOWN_STAGE = 'their stage';

export interface ClashResolution {
  message: string;
  undo: () => Promise<void>;
}

/**
 * Keep, Split and Clear plan for the clash cards, with Undo. Writes go through
 * `usePickActions`, so every one is offline-queued. A store failure rejects, so the
 * card can show `COPY.clash.failed`.
 *
 * `nowMs` is a clock that ticks: a plan never names a leaving time that has passed.
 */
export function useClashResolver(nowMs: number): {
  splitPlan: (group: ConflictGroup) => SplitPlan | null;
  /** The saved plan as it reads now, without its prefix, or null. */
  plannedSplit: (group: ConflictGroup) => string | null;
  keep: (group: ConflictGroup, keepSetId: string) => Promise<ClashResolution>;
  split: (group: ConflictGroup) => Promise<ClashResolution>;
  clearSplit: (group: ConflictGroup) => Promise<ClashResolution>;
  /** The first way to fix the clash with another slot of one of its acts, or null. */
  catchOption: (group: ConflictGroup) => CatchInstead | null;
  /** Remove the clashing pick and pick the other slot. Throws `COPY.alsoPlays.gone` when it is no longer free. */
  catchInstead: (group: ConflictGroup) => Promise<ClashResolution>;
} {
  const festival = useFestivalStore((s) => s.currentFestival);
  const stages = useFestivalStore((s) => s.stages);
  const sets = useFestivalStore((s) => s.sets);
  const days = useFestivalStore((s) => s.days);
  const myPicks = useFestivalStore(selectMyPicks) ?? EMPTY_PICKS;
  const notes = useFestivalStore((s) => s.currentProfile?.notes);
  const { savePick, removePick, saveNote, saveReminder } = usePickActions();

  const festivalId = festival?.id;
  const separator = festival?.b2bSeparator;
  const timeZone = resolveFestivalTimeZone(festival);

  const ctx = useMemo<SplitContext>(
    () => ({
      b2bSeparator: separator,
      timeZone,
      nowMs,
      stageName: (stageId) => stages.find((s) => s.id === stageId)?.name ?? UNKNOWN_STAGE,
      stageNames: [...stages.map((s) => s.name), UNKNOWN_STAGE],
    }),
    [separator, timeZone, nowMs, stages],
  );

  const apply = useCallback(
    async (change: ClashChange): Promise<ClashResolution> => {
      if (!festivalId) throw new Error('No festival selected. Open a festival, then try again.');
      const run = async (c: ClashChange) => {
        for (const p of c.picks) {
          if (p.to === null) await removePick(festivalId, p.setId);
          else await savePick(festivalId, p.setId, p.to);
        }
        for (const n of c.notes) await saveNote(festivalId, n.setId, n.to ?? '');
      };
      // Removing a pick also clears its reminder, so read the reminders before the change.
      const before = useFestivalStore.getState().currentProfile?.reminders;
      const lostReminders = change.picks.flatMap(({ setId, to }) => {
        const minutes = before?.[setId];
        return to === null && minutes != null ? [{ setId, minutes }] : [];
      });
      await run(change);
      const undo = async () => {
        await run(invertChange(change));
        for (const { setId, minutes } of lostReminders) {
          // saveReminder writes to the current profile, whatever festival it is given.
          if (useFestivalStore.getState().currentFestivalId !== festivalId) return;
          await saveReminder(festivalId, setId, minutes);
        }
      };
      return { message: change.message, undo };
    },
    [festivalId, savePick, removePick, saveNote, saveReminder],
  );

  const splitPlan = useCallback((group: ConflictGroup) => buildSplitPlan(group, ctx), [ctx]);

  const plannedSplit = useCallback((group: ConflictGroup) => savedSplitPlan(group, notes, ctx), [notes, ctx]);

  const keep = useCallback(
    (group: ConflictGroup, keepSetId: string) => apply(planKeep(group, keepSetId, separator)),
    [apply, separator],
  );

  const split = useCallback(
    async (group: ConflictGroup) => {
      const change = planSplit(group, notes, ctx);
      if ('error' in change) throw new Error(change.error);
      return apply(change);
    },
    [apply, notes, ctx],
  );

  const clearSplit = useCallback(
    async (group: ConflictGroup) => {
      const change = planClearSplit(group, notes, separator);
      if (!change) throw new Error('No split plan to remove.');
      return apply(change);
    },
    [apply, notes, separator],
  );

  const catchOption = useCallback(
    (group: ConflictGroup) =>
      catchInsteadOption(group, { sets, myPicks, days, timeZone, stages, nowMs: Date.now(), b2bSeparator: separator }),
    [sets, myPicks, days, timeZone, stages, separator],
  );

  const catchInstead = useCallback(
    async (group: ConflictGroup) => {
      const option = catchOption(group);
      if (!option) throw new Error(COPY.alsoPlays.gone);
      return apply(planCatchInstead(option));
    },
    [apply, catchOption],
  );

  return { splitPlan, plannedSplit, keep, split, clearSplit, catchOption, catchInstead };
}
