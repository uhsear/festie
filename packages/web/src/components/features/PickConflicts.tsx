import { useMemo, useState } from 'react';
import { CalendarClock, ChevronRight } from 'lucide-react';
import { useFestivalStore } from '@festie/shared/stores';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useFestival, useFestivalReadOnly, useClashResolver, useUnblockedProfiles } from '@festie/shared/hooks';
import { COPY, PRIORITY_SYMBOLS } from '@festie/shared/constants';
import { Priority } from '@festie/shared/types';
import ClashHatch from '../ui/ClashHatch';
import {
  buildPickConflicts,
  artistDisplayName,
  formatTime,
  fmtDurationMinutes,
  crewGoingLabel,
  resolveStageColor,
} from '@festie/shared/utils';
import type { ConflictGroup, ConflictPick } from '@festie/shared/utils';
import StageBadge from '../ui/StageBadge';
import PriorityIcon from '../ui/PriorityIcon';
import Button from '../ui/Button';
import { useToast } from '../../lib/toastContext';
import { cn } from '@/lib/utils';
import ArtistName from './ArtistName';

// Priority chip styling mirrors the Badge tint-ring roles (must=coral, want=aqua,
// maybe=amber) but inline here so the chip can sit tight against the time row.
const PRIORITY_CHIP: Record<Priority, { className: string }> = {
  must: { className: 'bg-accent-coral/20 text-[var(--color-coral-tint-text)]' },
  'want-to-see': { className: 'bg-accent-aqua/20 text-accent-aqua' },
  maybe: { className: 'bg-accent-amber/20 text-accent-amber' },
};

/**
 * Schedule-clash advisory for the /picks view. Pulls the user's own picks for the
 * selected day from the festival store, runs the shared `buildPickConflicts` (the
 * single source of truth for overlap detection + keep-recommendation), and renders
 * one compact card per clash group. Each card offers Keep (drops the other picks),
 * Split (saves a plan line in the note of the set you leave) and Clear plan, all
 * through `useClashResolver`, with Undo in a toast. The artist name opens the
 * set's detail panel.
 *
 * Crew context (which crew members are on each side) is wired the same way
 * `useCrewNudges` gets it — `allProfiles` from the festival store + the active
 * crew's member ids — but only when there's an active crew; otherwise the shared
 * util leaves `crewCount` undefined and the card simply omits it.
 *
 * Pass `groups` to render a ready-made list (the Picks page spans every day);
 * without it the component builds today's day-scoped groups itself.
 *
 * Renders nothing when there are no clashes.
 */
export default function PickConflicts({ groups: groupsProp }: { groups?: ConflictGroup[] } = {}) {
  const sets = useFestivalStore((state) => state.sets);
  const days = useFestivalStore((state) => state.days);
  const selectedDay = useFestivalStore((state) => state.selectedDay);
  const currentProfile = useFestivalStore((state) => state.currentProfile);
  const currentFestival = useFestivalStore((state) => state.currentFestival);
  const allProfiles = useUnblockedProfiles();
  const stages = useFestivalStore((state) => state.stages);

  const activeCrew = useCrewStore((state) => state.activeCrew);
  const crewMembers = useCrewStore((state) => state.crewMembers);

  const setDetailSet = useUIStore((state) => state.setDetailSet);
  const { splitPlan, plannedSplit, keep, split, clearSplit, catchOption, catchInstead } = useClashResolver();
  const { toast, toastUndo, toastError } = useToast();
  const [busy, setBusy] = useState(false);
  // Archived festivals are read-only: the resolution buttons stay visible but disabled.
  const readOnly = useFestivalReadOnly();
  const locked = busy || readOnly;
  const { getStageName, getStageColor: getStageColorRaw } = useFestival();
  // Map shared's platform-neutral fallback sentinel to the web muted CSS var.
  const getStageColor = (stageId: string) => resolveStageColor(getStageColorRaw(stageId), 'var(--color-text-muted)');

  const b2bSeparator = currentFestival?.b2bSeparator;
  const myUserId = currentProfile?.userId;
  const myPicks = currentProfile?.picks;
  const timeZone = currentFestival?.timeZone;

  const ownGroups = useMemo<ConflictGroup[]>(() => {
    if (groupsProp || !myPicks) return [];
    // Crew context only when there's an active crew (mirrors useCrewNudges); the
    // shared util gates on all three being present before populating crewCount.
    const wantCrew = !!activeCrew && !!myUserId;
    return buildPickConflicts({
      sets,
      myPicks,
      selectedDay,
      days,
      timeZone,
      stages,
      ...(wantCrew
        ? {
            allProfiles,
            crewMemberUserIds: new Set(crewMembers.map((m) => m.userId)),
            myUserId,
          }
        : {}),
    });
  }, [groupsProp, sets, myPicks, selectedDay, days, timeZone, stages, activeCrew, myUserId, allProfiles, crewMembers]);
  const groups = groupsProp ?? ownGroups;

  // Per group, computed once: the split plan, the planned line, the catch-instead option and the header text.
  // Not recomputed on a busy flip or a toast: splitPlan and plannedSplit are the costly calls at a large pick count.
  const derived = useMemo(
    () =>
      groups.map((group) => {
        const first = group.pairs[0];
        const walk = group.picks.length === 2 ? first?.walkMinutes : null;
        const walkText = walk && walk > 0 ? `${walk} min walk` : null;
        // Three or more sets share one group, so the longest overlap alone would read as the whole group's.
        const overlapText =
          group.overlapMin > 0
            ? group.picks.length > 2
              ? COPY.clash.manyOverlap(group.picks.length, fmtDurationMinutes(group.overlapMin))
              : `${fmtDurationMinutes(group.overlapMin)} overlap`
            : null;
        const meta = group.tight
          ? [first?.gapMinutes ? `${first.gapMinutes} min gap` : 'Back to back', walkText].filter(Boolean).join(' · ')
          : [overlapText, walkText].filter(Boolean).join(' · ');
        const dayIndex = group.picks[0]?.set.dayIndex ?? 0;
        const dayLabel = days.length > 1 ? days[dayIndex]?.label || days[dayIndex]?.date : undefined;
        return {
          plan: splitPlan(group),
          planned: plannedSplit(group),
          catchOpt: catchOption(group),
          meta,
          dayLabel,
        };
      }),
    [groups, days, splitPlan, plannedSplit, catchOption],
  );

  if (groups.length === 0) return null;

  // Find the set object behind a clashing pick so we can open its detail panel.
  const openSet = (pick: ConflictPick) => {
    const full = sets.find((s) => s.id === pick.set.id) ?? pick.set;
    setDetailSet(full);
  };

  const run = async (action: () => Promise<{ message: string; undo: () => Promise<void> }>) => {
    setBusy(true);
    try {
      const result = await action();
      toastUndo(result.message, () => {
        result.undo().catch(() => toast(COPY.clash.failed, 'error'));
      });
    } catch (err) {
      toastError(err, COPY.clash.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="clashes" tabIndex={-1} className="mb-3 flex flex-col gap-3 outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-aqua" aria-label="Schedule clashes">
      {groups.map((group, gi) => {
        const { plan, planned, catchOpt, meta, dayLabel } = derived[gi]!;

        return (
          <article
            key={`${group.recommendedKeepId}-${gi}`}
            className="rounded-lg border border-border bg-bg-card p-3"
          >
            <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <ClashHatch className="h-4 w-1.5" />
              <h2 className="text-sm font-bold text-text-primary">
                {`${group.tight ? COPY.clash.tight : COPY.clash.one}${dayLabel ? ` · ${dayLabel}` : ''}`}
              </h2>
              {planned && (
                <span className="shrink-0 rounded-full bg-accent-aqua/20 px-2 py-0.5 type-micro text-accent-aqua">
                  {COPY.clash.splitPlanned}
                </span>
              )}
              {meta && (
                <span className="ml-auto whitespace-nowrap text-xs font-semibold text-text-muted tabular-nums">{meta}</span>
              )}
            </div>

            <ul className="flex flex-col divide-y divide-border">
              {group.picks.map((pick) => {
                const isKeep = pick.set.id === group.recommendedKeepId;
                const dn = artistDisplayName(pick.set, b2bSeparator);
                const stageName = getStageName(pick.set.stageId) || pick.set.stageName || '';
                const stageColor = getStageColor(pick.set.stageId);
                const chip = PRIORITY_CHIP[pick.priority];
                const startLabel = pick.set.startTime ? formatTime(pick.set.startTime) : 'TBA';
                const endLabel = pick.set.endTime ? formatTime(pick.set.endTime) : '';
                const timeRange = endLabel ? `${startLabel} – ${endLabel}` : startLabel;

                return (
                  <li
                    key={pick.set.id}
                    className={cn(
                      // The card already has the border; rows are split by a divider, not boxed again.
                      // Recommended keep uses the aqua accent (NOT coral: coral is danger/SOS only):
                      // a faint aqua wash marks it.
                      'px-1 py-2 first:pt-0 last:pb-0',
                      isKeep && 'rounded-lg bg-accent-aqua/5',
                    )}
                  >
                    {/* Fixed layout, the same for every row at every width: the title (may wrap) with the details
                        chevron, one time-and-stage line (the stage truncates, never wraps), then one badge line.
                        The duration rides the badge line, so the stage keeps the room a long duration would take. */}
                    <div className="flex items-start gap-2">
                      <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere] text-left text-sm font-bold text-text-primary">
                        <ArtistName set={pick.set} separator={b2bSeparator} />
                      </span>
                      <button
                        type="button"
                        className={cn(
                          '-my-2 -mr-1 flex min-h-11 min-w-11 shrink-0 items-center justify-center text-text-secondary hover:text-accent-aqua',
                          'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
                        )}
                        aria-label={`Open details for ${dn}`}
                        onClick={() => openSet(pick)}
                      >
                        <ChevronRight className="h-5 w-5" aria-hidden="true" />
                      </button>
                    </div>

                    <div data-testid="clash-row-time" className="-mt-1 flex flex-nowrap items-center gap-x-2 text-xs text-text-muted">
                      <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="shrink-0 tabular-nums whitespace-nowrap">{timeRange}</span>
                      {stageName && <StageBadge variant="pick" stageName={stageName} stageColor={stageColor} className="min-w-0" />}
                    </div>

                    <div data-testid="clash-row-badges" className="mt-1 flex flex-wrap items-center gap-1">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2 py-0.5 type-micro',
                          chip.className,
                        )}
                      >
                        <PriorityIcon priority={pick.priority} className="h-4 w-4" filled />
                        {PRIORITY_SYMBOLS[pick.priority].short}
                      </span>
                      {isKeep && (
                        // Outlined, so it reads as advice and not as a second priority tint.
                        <span className="rounded-full border border-accent-aqua px-2 py-0.5 type-micro text-accent-aqua">
                          {COPY.clash.suggested}
                        </span>
                      )}
                      <span className="whitespace-nowrap text-xs text-text-muted tabular-nums">{fmtDurationMinutes(pick.durationMin)}</span>
                    </div>

                    {typeof pick.crewCount === 'number' && pick.crewCount > 0 && (
                      <div className="mt-1 text-xs text-text-secondary">
                        {crewGoingLabel(pick.crewCount, pick.crewBreakdown ?? '')}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {(planned || plan) && (
              <p className="mt-2 text-xs text-text-secondary">{planned ?? plan?.sentence}</p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <p className="basis-full text-xs font-semibold text-text-secondary">{COPY.clash.chooseKeep}</p>
              {catchOpt && (
                <Button
                  variant="primary"
                  size="sm"
                  className="min-h-[44px]"
                  disabled={locked}
                  aria-label={COPY.alsoPlays.catchInsteadA11y(catchOpt.artist, catchOpt.to.when)}
                  onClick={() => run(() => catchInstead(group))}
                >
                  {COPY.alsoPlays.catchInstead(catchOpt.artist, catchOpt.to.day)}
                </Button>
              )}
              {group.picks.map((pick) => {
                const dn = artistDisplayName(pick.set, b2bSeparator);
                const others = group.picks.length - 1;
                return (
                  <Button
                    key={pick.set.id}
                    variant="secondary"
                    size="sm"
                    className="min-h-[44px]"
                    disabled={locked}
                    aria-label={`Keep ${dn} and remove the other ${others === 1 ? 'pick' : `${others} picks`}`}
                    onClick={() => run(() => keep(group, pick.set.id))}
                  >
                    Keep {dn}
                  </Button>
                );
              })}
              {planned ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-[44px]"
                  disabled={locked}
                  onClick={() => run(() => clearSplit(group))}
                >
                  {COPY.clash.clearPlan}
                </Button>
              ) : (
                plan && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="min-h-[44px]"
                    disabled={locked}
                    aria-label={`Split: ${plan.sentence}`}
                    onClick={() => run(() => split(group))}
                  >
                    {COPY.clash.split}
                  </Button>
                )
              )}
            </div>
          </article>
        );
      })}
    </section>
  );
}
