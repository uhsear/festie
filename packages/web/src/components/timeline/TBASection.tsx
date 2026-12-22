import React, { useMemo } from 'react';
import { FestivalSet, Priority, Stage, Festival } from '@festie/shared/types';
import { artistDisplayName, getAvatarColor, getInitials, groupUntimedByStage, setTimeRangeLabel } from '@festie/shared/utils';
import { PRIORITY_SYMBOLS, COPY } from '@festie/shared/constants';
import PriorityIcon from '../ui/PriorityIcon';
import { cn } from '../../lib/utils';
import { avatarInk } from '../../lib/avatarInk';
import ArtistName from '../features/ArtistName';

export interface TBASectionProps {
  sets: FestivalSet[];
  stages: Stage[];
  getMyPick: (setId: string) => Priority | null | undefined;
  getOtherPicks: (setId: string) => Array<{ profileId: string; priority: Priority; name?: string }>;
  conflictIds: Set<string>;
  canPick: boolean;
  currentFestival: Festival | null;
  getStageColor: (stageId: string) => string;
  onSavePick: (setId: string, priority: string | null) => void;
  onOpenDetail: (set: FestivalSet) => void;
  /** True when no set on the day has a time: swaps the heading for the "times aren't out yet" copy. */
  allTba?: boolean;
  /** Extra classes for the card: the days-only page passes `flex-1` so the card fills the scroller instead of ending mid-page. */
  className?: string;
}

export default function TBASection({
  sets,
  stages,
  getMyPick,
  getOtherPicks,
  conflictIds: _conflictIds,
  canPick,
  currentFestival,
  getStageColor,
  onSavePick,
  onOpenDetail,
  allTba,
  className,
}: TBASectionProps) {
  const groups = useMemo(
    () => groupUntimedByStage(sets, stages, currentFestival?.b2bSeparator),
    [sets, stages, currentFestival?.b2bSeparator],
  );
  return (
    <div
      className={cn(
        // Below md the grid shell drops its side padding (pages.css), so the card brings the 24px gutter itself.
        'mt-5 max-md:mx-6 p-[var(--space-6)] flex flex-col',
        'bg-[var(--color-bg-card)] rounded-lg',
        'border border-[var(--color-border)]',
        // fade-in animation kept via keyframe reference
        'animate-[timeline-legend-fade_var(--duration-med)_var(--ease-out)_both]',
        'motion-reduce:!animate-none',
        className,
      )}
    >
      {allTba ? (
        <div className="mb-3">
          <h2 className="text-[length:var(--font-size-16)] font-bold text-[var(--color-text-primary)]">
            {COPY.grid.tbaTitle}
          </h2>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{COPY.grid.tbaBody}</p>
        </div>
      ) : (
        <h2 className="text-[length:var(--font-size-12)] font-bold text-[var(--color-text-muted)] uppercase tracking-[0.5px] mb-3">
          {sets.every((s) => setTimeRangeLabel(s)) ? COPY.grid.tbaOrphanTitle : COPY.grid.tbaSectionTitle}
        </h2>
      )}
      {/* Columns flex from 220px and share the card width, so they start at the heading's edge instead of being centred in from it.
          Each column is a tinted lane that stretches to the card's bottom, like the stage columns of the grid it will become. */}
      <div className="grid flex-1 grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-[var(--space-4)]">
        {groups.map((g) => (
          <div key={g.stage?.id ?? 'unknown-stage'} className="rounded-b-sm bg-[var(--color-overlay-2)]">
            <h3
              data-stage-header
              className="mb-2 border-t-[3px] px-2 pt-1.5 text-[length:var(--font-size-14)] font-bold text-[var(--color-text-primary)]"
              style={{ borderTopColor: g.stage ? getStageColor(g.stage.id) : 'var(--color-border)' }}
            >
              {g.stage?.name ?? COPY.grid.stageUnknown}{' '}
              <span className="font-normal text-[var(--color-text-muted)]">· {g.sets.length}</span>
            </h3>
            {/* One lane (no stages yet) spans the whole card, so wrap its cards into columns instead of one long list. */}
            <div
              data-tba-sets
              className={cn(
                'gap-2 px-2 pb-2',
                groups.length === 1 ? 'grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))]' : 'flex flex-col',
              )}
            >
        {g.sets.map((s, idx) => {
          const myPick = getMyPick(s.id);
          const others = getOtherPicks(s.id);
          const stage = stages.find((st) => st.id === s.stageId);
          const dn = artistDisplayName(s, currentFestival?.b2bSeparator);
          const timeRange = setTimeRangeLabel(s);

          return (
            <div
              key={s.id}
              className={cn(
                'relative stagger-item',
                'px-3 py-2.5',
                'bg-[var(--color-bg-secondary)] rounded-sm',
                'border border-[var(--color-border)]',
                'cursor-pointer',
                'transition-[scale,box-shadow] duration-(--duration-med)',
                'ease-out',
                'press-scale',
                'hover:bg-[var(--color-bg-hover)] hover:outline-2 hover:outline-[var(--color-accent-aqua)]',
                'focus-visible:bg-[var(--color-bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--color-accent-aqua)]',
                'motion-reduce:!transition-none',
                // Priority border-left tint
                myPick === 'must' && 'shadow-[inset_0_0_24px_rgba(var(--accent-coral-rgb),0.12)]',
                myPick === 'want-to-see' && 'shadow-[inset_0_0_24px_var(--color-aqua-a12)]',
                myPick === 'maybe' && 'shadow-[inset_0_0_24px_var(--color-amber-a12)]',
              )}
              style={{ '--i': idx } as React.CSSProperties}
            >
              {/* Positioned click overlay — keeps outer div non-interactive so
                  priority buttons inside don't trigger nested-interactive. */}
              <button
                type="button"
                className="absolute inset-0 z-[1] cursor-pointer border-0 bg-transparent p-0 m-0"
                aria-label={`${dn}${stage ? ' at ' + stage.name : ''}, ${timeRange ?? COPY.tba.time}${myPick ? ', ' + PRIORITY_SYMBOLS[myPick].label : ''}`}
                onClick={() => onOpenDetail(s)}
              />
              <div className="relative z-[2] pointer-events-none font-semibold text-sm mb-1">
                <ArtistName set={s} separator={currentFestival?.b2bSeparator} />
              </div>
              {timeRange ? (
                <div className="relative z-[2] pointer-events-none mb-1 text-[length:var(--font-size-12)] text-[var(--color-text-secondary)]">
                  {timeRange}
                </div>
              ) : null}

              {/* Priority pick buttons */}
              {canPick && (
                <div className="relative z-[2] flex flex-wrap gap-[var(--space-2)] mt-1.5">
                  {(['must', 'want-to-see', 'maybe'] as const).map((p) => {
                    const active = myPick === p;
                    return (
                      <button
                        key={p}
                        className={cn(
                          'relative',
                          'bg-[var(--color-overlay-2)] border border-[var(--color-border)]',
                          'rounded-xs',
                          'text-[var(--color-text-secondary)] cursor-pointer',
                          'inline-flex items-center gap-1 min-h-11 px-2.5 text-[length:var(--font-size-12)] font-semibold leading-none',
                          'transition-[color,border-color,background-color] duration-(--duration-slow) ease-(--ease-standard)',
                          'hover:text-[var(--color-text-primary)] hover:border-[var(--color-accent-aqua)] hover:bg-[var(--color-overlay-4)]',
                          'focus-visible:outline-2 focus-visible:outline-[var(--color-accent-aqua)] focus-visible:outline-offset-1',
                          // Active priority states
                          active &&
                            p === 'must' &&
                            // Filled coral is reserved for SOS.
                            'text-text-primary border-priority-must opacity-100',
                          active &&
                            p === 'want-to-see' &&
                            'bg-[var(--color-priority-want)] text-[var(--text-on-light-accent)] border-[var(--color-priority-want)] opacity-100',
                          active &&
                            p === 'maybe' &&
                            'bg-[var(--color-priority-maybe)] text-[var(--text-on-light-accent)] border-[var(--color-priority-maybe)] opacity-100',
                        )}
                        type="button"
                        aria-pressed={active ? 'true' : 'false'}
                        aria-label={`${PRIORITY_SYMBOLS[p].label}: ${dn}`}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onSavePick(s.id, active ? null : p);
                        }}
                      >
                        <PriorityIcon priority={p} className={cn('w-4 h-4', active && p === 'must' && 'text-priority-must')} filled={active} />
                        <span>{PRIORITY_SYMBOLS[p].short}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Crew overlap */}
              {others.length > 0 && (
                <div
                  className="relative z-[2] mt-1 flex items-center gap-0.5"
                  role="list"
                  aria-label={COPY.tba.crewAlsoPicked(others.length)}
                >
                  {others.slice(0, 3).map((o) => {
                    const name = o.name || 'Crew member';
                    const ink = avatarInk(getAvatarColor(name));
                    return (
                      <div
                        key={o.profileId}
                        role="listitem"
                        aria-label={`${name} (${PRIORITY_SYMBOLS[o.priority].label})`}
                        className={cn(
                          'inline-flex items-center justify-center',
                          'rounded-full font-bold',
                          'shrink-0',
                          'h-4 w-4 text-[length:var(--font-size-10)]',
                        )}
                        style={{ background: ink.background, color: ink.color }}
                      >
                        {getInitials(name)}
                      </div>
                    );
                  })}
                  {others.length > 3 && (
                    <span className="text-[length:var(--font-size-10)] text-text-secondary ml-0.5" aria-hidden="true">
                      +{others.length - 3}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
