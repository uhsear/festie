import { useMemo, useState, useCallback } from 'react';
import { X } from 'lucide-react';
import { usePicks, useCrewNudges, useFestival } from '@festie/shared/hooks';
import { selectMyPicks, useFestivalStore } from '@festie/shared/stores';
import { COPY } from '@festie/shared/constants';
import type { FestivalSet, Priority } from '@festie/shared/types';
import { addLabel, artistDisplayName, buildOverlapBreakdown, crewPickAddedMessage, goingLabel, resolveFestivalTimeZone, resolveStageColor } from '@festie/shared/utils';
import StageBadge from '../ui/StageBadge';
import CrewOverlapAvatars, { OverlapFriend } from './CrewOverlapAvatars';
import { cn } from '@/lib/utils';
import ArtistName from './ArtistName';
import { useToast } from '../../lib/toastContext';

/**
 * Stable per-set session-dismiss key so an added/dismissed suggestion never
 * re-nags within a browser session (mirrors ClashPrompt's pairKey pattern).
 */
function dismissKey(setId: string): string {
  return `festie-crew-nudge:${setId}`;
}

function wasDismissed(setId: string): boolean {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(dismissKey(setId)) === '1';
  } catch {
    return false;
  }
}

/**
 * "Your crew is seeing these" — a dismissible strip on /picks surfacing sets the
 * crew has consensus on that the current user hasn't picked. One-tap Add applies
 * the crew's top priority via the optimistic/offline-queued savePick; once added
 * the underlying useCrewNudges drops the row (getMyPick is now set). Renders
 * nothing when there are no suggestions.
 */
export default function CrewSuggestionStrip({ title = 'Your crew is seeing these' }: { title?: string } = {}) {
  const nudges = useCrewNudges();
  const { savePick, removePick } = usePicks();
  const { toastUndo, toastError } = useToast();
  const sets = useFestivalStore((state) => state.sets);
  const days = useFestivalStore((state) => state.days);
  const stages = useFestivalStore((state) => state.stages);
  const myPicks = useFestivalStore(selectMyPicks);
  const { getStageColor: getStageColorRaw, getStageName } = useFestival();
  // Map shared's platform-neutral fallback sentinel to the web muted CSS var.
  const getStageColor = (stageId: string) => resolveStageColor(getStageColorRaw(stageId), 'var(--color-text-muted)');
  const currentFestival = useFestivalStore((state) => state.currentFestival);
  const b2bSeparator = currentFestival?.b2bSeparator;

  // Dismissals made on this page; earlier ones live in sessionStorage and are read at filter
  // time, because nudges load after mount and a mount-time seed would find nothing on a reload.
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());

  const dismiss = useCallback((setId: string) => {
    setDismissed((prev) => {
      const next = new Set(prev);
      next.add(setId);
      return next;
    });
    try {
      sessionStorage?.setItem(dismissKey(setId), '1');
    } catch {
      /* private mode / quota — in-memory dismissal still holds */
    }
  }, []);

  const visible = useMemo(
    () => nudges.filter((n) => !dismissed.has(n.set.id) && !wasDismissed(n.set.id)),
    [nudges, dismissed],
  );

  const handleAdd = useCallback(
    (set: FestivalSet, priority: Priority) => {
      if (!currentFestival) return;
      const festivalId = currentFestival.id;
      // The message is built from the picks as they are before the write.
      const message = crewPickAddedMessage({
        set,
        priority,
        sets: sets ?? [],
        myPicks: myPicks ?? {},
        days: days ?? [],
        timeZone: resolveFestivalTimeZone(currentFestival),
        stages,
        b2bSeparator,
      });
      toastUndo(message, () => {
        removePick(festivalId, set.id).catch((err: unknown) => toastError(err, COPY.crewPickAdded.undoFailed));
      });
      // savePick is optimistic and offline-queued; once it lands useCrewNudges drops this row.
      savePick(festivalId, set.id, priority).catch((err: unknown) => toastError(err, COPY.crewPickAdded.failed));
    },
    [currentFestival, savePick, removePick, toastUndo, toastError, sets, days, stages, myPicks, b2bSeparator],
  );

  if (visible.length === 0) return null;

  return (
    <section
      className="mb-3 rounded-lg border border-glass-border bg-bg-card p-3"
      aria-label="Crew suggestions"
    >
      <h2 className="mb-2 text-sm font-bold text-text-primary">{title}</h2>
      <ul className="flex flex-col gap-2">
        {visible.map((nudge) => {
          const set = nudge.set;
          const dn = artistDisplayName(set, b2bSeparator);
          const stageColor = getStageColor(set.stageId);
          const stageName = getStageName(set.stageId) || set.stageName || '';
          // Going-count phrasing, e.g. "3 going — 2 must, 1 want".
          const breakdown = buildOverlapBreakdown(nudge.backers);
          // Feed the avatar cluster the same priority-grouped shape SetCard uses.
          const friends: OverlapFriend[] = nudge.backers.map((b) => ({
            profileId: b.userId,
            name: b.name,
            priority: b.priority,
          }));

          return (
            <li key={set.id} className="flex items-center gap-3 rounded-xl border border-border bg-bg-card px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="break-words text-sm font-bold text-text-primary">
                  <ArtistName set={set} separator={b2bSeparator} />
                </div>
                {stageName && (
                  <div className="mt-1">
                    <StageBadge variant="pick" stageName={stageName} stageColor={stageColor} />
                  </div>
                )}
                <div className="mt-1 flex items-center gap-2">
                  <CrewOverlapAvatars friends={friends} artistName={dn} />
                  <span className="text-xs text-text-muted">{goingLabel(nudge.count, breakdown)}</span>
                </div>
              </div>

              <button
                type="button"
                className={cn(
                  'min-h-11 shrink-0 rounded-full px-4 py-2 text-sm font-bold',
                  'bg-accent-aqua text-[var(--text-on-light-accent)]',
                  'transition-[scale,box-shadow] duration-(--duration-med) press-scale',
                  'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
                )}
                aria-label={addLabel(dn, nudge.count, breakdown)}
                onClick={() => handleAdd(set, nudge.topPriority)}
              >
                Add
              </button>
              <button
                type="button"
                className={cn(
                  'flex h-11 w-11 shrink-0 items-center justify-center rounded-full',
                  'text-text-muted hover:text-text-secondary',
                  'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
                )}
                aria-label={`Dismiss suggestion: ${dn}`}
                onClick={() => dismiss(set.id)}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
