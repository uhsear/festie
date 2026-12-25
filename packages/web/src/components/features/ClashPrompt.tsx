import { useMemo, useState, useCallback } from 'react';
import { FestivalDay, FestivalSet, Priority, Stage } from '@festie/shared/types';
import { formatTime, artistDisplayName, festivalStartMinutes, buildLeaveAtPlan, leaveAtLine, undecidedClashes } from '@festie/shared/utils';
import { clashPromptCopy, clashesWith } from '@festie/shared/constants';
import Button from '../ui/Button';
import { ClashMark } from '../ui/ClashHatch';
import ArtistName from './ArtistName';

interface Props {
  /** The set currently open in the detail panel. */
  currentSet: FestivalSet;
  /**
   * Sets that overlap `currentSet` and are also PICKED — already day-index
   * guarded and de-duped upstream by `detectConflicts` in conflicts.ts.
   */
  conflicts: FestivalSet[];
  b2bSeparator?: string;
  /** Festival days, zone and stage pins: with `days` each clash shows a leave-at plan. */
  days?: FestivalDay[];
  timeZone?: string;
  stages?: ReadonlyArray<Pick<Stage, 'id' | 'latitude' | 'longitude'>>;
  /** The clock: it keeps the leave-at plan out of the past, and ends the question when one of the two sets ends. */
  nowMs: number;
  /**
   * Resolve the user's pick priority for a set. When both sides of a clash are
   * `must`, the prompt escalates to an explicit "you have a conflict" — the
   * unavoidable decision worth surfacing loudly (Clashfinder pattern). Optional:
   * without it every clash uses the softer "keep one" copy.
   */
  getPriority?: (setId: string) => Priority | null | undefined;
  /**
   * Demote/clear one side of a clash. Maps to usePickClear, which is
   * offline-queued and shows an Undo toast; `label` is the cleared act's name.
   */
  onClear: (setId: string, label: string) => void;
  /** Archived festival: Keep X / Keep Y would clear a pick, so they are disabled. "Keep both" stays live. */
  readOnly?: boolean;
}

/**
 * Stable, order-independent key for a clash pair so a resolved/dismissed pair
 * never re-nags within a session (the quiet "Clashes with" line stays as the
 * ambient marker — the box is the one-shot actionable nudge).
 */
function pairKey(a: string, b: string): string {
  return ['festie-clash', ...[a, b].sort()].join(':');
}

/**
 * Earliest overlap start — "2 acts at 8:30" anchors on whichever set starts
 * latest (that is when the two are first both on stage), matching the
 * overlapStart math in conflicts.ts.
 */
function overlapStartLabel(a: FestivalSet, b: FestivalSet): string {
  const aS = festivalStartMinutes(a.startTime);
  const bS = festivalStartMinutes(b.startTime);
  const later = aS >= bS ? a : b;
  return formatTime(later.startTime);
}

/**
 * Inline clash prompt (M1). For each overlapping PICKED pair through the open
 * set, names both acts and lets the user keep one — clearing the other via
 * savePick(...,null). Shows once per pair per session; once resolved or
 * dismissed, one quiet "Clashes with" line carries the signal.
 */
export default function ClashPrompt({ currentSet, conflicts: allConflicts, b2bSeparator, days, timeZone, stages, nowMs, getPriority, onClear, readOnly = false }: Props) {
  const conflicts = useMemo(
    () => undecidedClashes(currentSet, allConflicts, { days, timeZone, nowMs }),
    [currentSet, allConflicts, days, timeZone, nowMs],
  );
  // Session-dismissed pairs (resolve or "keep both"). Seeded from sessionStorage
  // so a closed/reopened panel doesn't re-nag the same clash.
  const [dismissed, setDismissed] = useState<Set<string>>(() => {
    const next = new Set<string>();
    if (typeof sessionStorage === 'undefined') return next;
    for (const c of conflicts) {
      const k = pairKey(currentSet.id, c.id);
      if (sessionStorage.getItem(k) === '1') next.add(k);
    }
    return next;
  });

  const dismissPair = useCallback((key: string) => {
    setDismissed((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    try {
      sessionStorage?.setItem(key, '1');
    } catch {
      /* private mode / quota — in-memory dismissal still holds */
    }
  }, []);

  const active = useMemo(
    () => conflicts.filter((c) => !dismissed.has(pairKey(currentSet.id, c.id))),
    [conflicts, dismissed, currentSet.id],
  );

  if (conflicts.length === 0) return null;

  const quietNames = conflicts
    .filter((c) => dismissed.has(pairKey(currentSet.id, c.id)))
    .map((c) => artistDisplayName(c, b2bSeparator));
  const currentName = artistDisplayName(currentSet, b2bSeparator);

  return (
    <div className="flex flex-col gap-3">
      {active.map((c) => {
        const key = pairKey(currentSet.id, c.id);
        const otherName = artistDisplayName(c, b2bSeparator);
        const at = overlapStartLabel(currentSet, c);
        // Both sides a must-see → escalate to an explicit conflict.
        const hard = getPriority?.(currentSet.id) === 'must' && getPriority?.(c.id) === 'must';
        const { title, body } = clashPromptCopy({ hard, at, currentName, otherName });
        const plan = days
          ? buildLeaveAtPlan({
              a: currentSet, b: c, days, timeZone, stages, nowMs,
              priorityA: getPriority?.(currentSet.id), priorityB: getPriority?.(c.id),
            })
          : null;
        return (
          <div key={c.id} className="rounded-DEFAULT bg-[var(--color-clash-tint)] p-4">
            {/* Only words that stay the same: the plan line below changes each minute, and an alert is read out again on every change. */}
            <div role="alert">
              <div className="flex items-center gap-1.5 text-sm font-bold text-[var(--color-text-danger)]">
                <ClashMark />
                <span>{title}</span>
              </div>
              <div className="mt-1 text-[length:var(--font-size-14)] text-text-secondary">{body}</div>
            </div>
            <div className="mt-1 text-[length:var(--font-size-14)] font-semibold text-accent-aqua">
              <ArtistName set={c} separator={b2bSeparator} />
            </div>
            {plan && (
              <div className="mt-1 text-[length:var(--font-size-14)] text-text-primary">
                {leaveAtLine(plan, (s) => artistDisplayName(s, b2bSeparator))}
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                type="button"
                disabled={readOnly}
                aria-label={`Keep ${currentName}, clear ${otherName}`}
                onClick={() => {
                  onClear(c.id, otherName);
                  dismissPair(key);
                }}
              >
                {`Keep ${currentName}`}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                disabled={readOnly}
                aria-label={`Keep ${otherName}, clear ${currentName}`}
                onClick={() => {
                  onClear(currentSet.id, currentName);
                  dismissPair(key);
                }}
              >
                {`Keep ${otherName}`}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                aria-label="Keep both acts"
                onClick={() => dismissPair(key)}
              >
                Keep both
              </Button>
            </div>
          </div>
        );
      })}
      {quietNames.length > 0 && (
        <div className="flex items-center gap-1.5 text-xs text-text-muted">
          <ClashMark />
          <span>{clashesWith(quietNames)}</span>
        </div>
      )}
    </div>
  );
}
