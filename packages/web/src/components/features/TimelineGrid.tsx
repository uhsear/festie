import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FestivalSet, Priority, Stage, Festival } from '@festie/shared/types';
import {
  setMinuteRange,
  twoUpColumnWidth,
  gridNeighbour,
  type ClashMark,
  type GridNavCell,
  type GridNavKey,
  type GridCrewAvatars,
  fmtHour,
} from '@festie/shared/utils';
import { COPY } from '@festie/shared/constants';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { cn } from '../../lib/utils';
import { stageTextColor } from '../ui/StageBadge';
import TimelineGridCell, { type TileEntrance } from './TimelineGridCell';

const SLOT_MINUTES = 15;

const NAV_KEYS: ReadonlySet<string> = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

// An axis label hangs below its tick line: 4px of padding plus half a 12px line puts its centre about 12px under the line.
const AXIS_LABEL_CENTER_PX = 12;
// Half the NOW pill (12px text, 1px padding) plus half an axis label, so closer centres than this print over each other.
const NOW_PILL_CLEARANCE_PX = 18;

/**
 * The hour axis tick (in minutes) whose label the NOW pill would print over, or null.
 * The pill is centred on the now line, so a label up to a pill below the line collides as well as one beside it.
 * Both texts grow with the browser font size and the rows do not, so `textScale` (2 at 200% text) widens the reach.
 */
export function axisTickUnderNowPill(nowMin: number, rowHeight: number, textScale = 1): number | null {
  const pxPerMinute = rowHeight / SLOT_MINUTES;
  const before = Math.floor(nowMin / 60) * 60;
  let hit: number | null = null;
  let nearest = NOW_PILL_CLEARANCE_PX * textScale;
  for (const tick of [before, before + 60]) {
    const gap = Math.abs((nowMin - tick) * pxPerMinute - AXIS_LABEL_CENTER_PX * textScale);
    if (gap < nearest) {
      nearest = gap;
      hit = tick;
    }
  }
  return hit;
}

interface TimelineStaticLayerProps {
  visibleStages: Stage[];
  timeBounds: { minMin: number; maxMin: number; totalSlots: number };
  rowHeight: number;
  /** Minute of the axis label the NOW pill sits on, so that one label is blanked instead of printed under the pill. */
  hiddenTickMin: number | null;
}

/**
 * Row rules for one stage column, painted as two background gradients instead
 * of one bordered div per 15-minute slot. Each slot keeps a 1px bottom rule in
 * --color-border; slots that start on the hour use --color-border-light. With
 * 8 stages x ~60 slots that was ~500 divs to style and lay out on every switch.
 */
function columnRules(minMin: number, rowHeight: number): React.CSSProperties {
  // First slot index that starts on the hour (minMin is a multiple of 15).
  const firstHour = ((60 - (minMin % 60)) % 60) / SLOT_MINUTES;
  // One tile = one hour (4 slots), each slot's rule drawn once: both colours are
  // translucent, so overlapping two gradients would brighten the hour rule.
  const stops = [0, 1, 2, 3].map((j) => {
    const color = j === 0 ? 'var(--color-border-light)' : 'var(--color-border)';
    const end = (j + 1) * rowHeight;
    return `transparent ${j * rowHeight}px ${end - 1}px, ${color} ${end - 1}px ${end}px`;
  });
  return {
    backgroundImage: `linear-gradient(to bottom, ${stops.join(', ')})`,
    backgroundSize: `100% ${rowHeight * 4}px`,
    backgroundPosition: `0 ${firstHour * rowHeight}px`,
    backgroundRepeat: 'repeat-y',
  };
}

/**
 * The non-interactive background of the grid: the left-axis time labels and the
 * per-stage background columns. They depend ONLY on the visible stages, time
 * bounds and row height, yet were rebuilt on every parent render (own-pick
 * toggle, now-line tick, hover state, etc.). Hoisting them into a React.memo
 * subcomponent keyed on those props skips the rebuild entirely unless the
 * day/stage selection or time window actually changes.
 */
const TimelineStaticLayer = React.memo(function TimelineStaticLayerImpl({
  visibleStages,
  timeBounds,
  rowHeight,
  hiddenTickMin,
}: TimelineStaticLayerProps) {
  const rules = columnRules(timeBounds.minMin, rowHeight);
  return (
    <>
      {/* Time labels on left axis */}
      {Array.from({ length: timeBounds.totalSlots }, (_, i) => {
        const mins = timeBounds.minMin + i * SLOT_MINUTES;
        const mm = mins % 60;
        return (
          <div
            key={`time-${i}`}
            // Decorative: each set's button name already carries its times.
            aria-hidden="true"
            className={cn(
              'sticky left-0',
              // 52px gutter on a phone: 10px a side leaves only 31px of text room, too tight for "21:00".
              // Fixed px on wide screens: a rem padding doubles with large text and pushes the hour off the left edge.
              'px-1 py-1 sm:px-[10px]',
              'text-[length:var(--font-size-12)] font-semibold text-[var(--color-text-muted)]',
              'bg-[var(--color-bg-primary)]',
              'border-r border-r-[var(--color-border)]',
              'flex items-start justify-end whitespace-nowrap',
              'tabular-nums [font-feature-settings:"tnum"_1]',
              'tracking-[0.01em]',
              // Large text is taller than a row: the hour paints over the empty cell below it, and on a phone it sits tighter.
              mm === 0 ? 'z-5 max-[18rem]:leading-none [scroll-snap-align:start_none]' : 'z-4',
            )}
            style={{
              gridRow: i + 2,
              gridColumn: 1,
              borderBottom: mm === 0 ? '1px solid var(--color-border-light)' : '1px solid var(--color-border)',
            }}
          >
            {mm === 0 && mins !== hiddenTickMin ? fmtHour(mins) : ''}
          </div>
        );
      })}

      {/* One background column per stage, spanning every slot row */}
      {visibleStages.map((st, ci) => (
        <div
          key={`col-${st.id}`}
          className="border-r border-r-[var(--color-border)]"
          style={{ gridRow: `2 / span ${timeBounds.totalSlots}`, gridColumn: ci + 2, ...rules }}
        />
      ))}
    </>
  );
});

interface TimelineGridProps {
  visibleStages: Stage[];
  timedSets: FestivalSet[];
  timeBounds: { minMin: number; maxMin: number; totalSlots: number };
  selectedDay: number;
  rowHeight: number;
  vpW: number;
  nowIndicator: number | null;
  clashMarks: Map<string, ClashMark>;
  canPick: boolean;
  currentFestival: Festival | null;
  gridRef: React.RefObject<HTMLDivElement | null>;
  getMyPick: (setId: string) => Priority | null | undefined;
  /** Crew-scoped avatars per set, built once by the route (sets nobody in the crew picked are absent). */
  crewBySet: ReadonlyMap<string, GridCrewAvatars>;
  getStageColor: (stageId: string) => string;
  onSetClick: (set: FestivalSet) => void;
  onSavePick: (setId: string, priority: string | null) => void;
}

// Module level, so it outlives the route: the staggered entrance plays on the first grid of the visit only.
let gridEntered = false;

export function resetGridEntrance() {
  gridEntered = false;
}

/**
 * How each tile arrives: staggered on the first grid of the visit, from the new day's side on a day change. A tile that
 * a filter or a search brings back, or one added later, does not move.
 */
function useTileEntrance(day: number, sets: FestivalSet[]): (setId: string) => TileEntrance {
  const [entrance, setEntrance] = useState(() => ({
    day,
    kind: (gridEntered ? 'none' : 'stagger') as TileEntrance,
    ids: new Set(sets.map((s) => s.id)),
  }));
  const shown = new Set(sets.map((s) => s.id));
  if (entrance.day !== day) {
    setEntrance({ day, kind: day > entrance.day ? 'day-enter-next' : 'day-enter-prev', ids: shown });
  } else if ([...entrance.ids].some((id) => !shown.has(id))) {
    setEntrance({ ...entrance, ids: new Set([...entrance.ids].filter((id) => shown.has(id))) });
  }
  useEffect(() => {
    if (sets.length > 0) gridEntered = true;
  }, [sets]);
  return (setId) => (entrance.ids.has(setId) ? entrance.kind : 'none');
}

export default function TimelineGrid({
  visibleStages,
  timedSets,
  timeBounds,
  selectedDay,
  rowHeight,
  vpW,
  nowIndicator,
  clashMarks,
  canPick,
  currentFestival,
  gridRef,
  getMyPick,
  crewBySet,
  getStageColor,
  onSetClick,
  onSavePick,
}: TimelineGridProps) {
  const theme = useUIStore((state) => state.theme);
  const entranceOf = useTileEntrance(selectedDay, timedSets);
  // Pre-compute stageId -> sets map once instead of filtering inside every
  // stage column .map() iteration. O(n) once vs O(stages * sets) per render.
  const setsByStage = useMemo(() => {
    const m = new Map<string, FestivalSet[]>();
    for (const s of timedSets) {
      const arr = m.get(s.stageId) || [];
      arr.push(s);
      m.set(s.stageId, arr);
    }
    return m;
  }, [timedSets]);

  // Single source of truth for the gutter width — the now-line offset below
  // must match this exactly, or it starts inside the first column instead of
  // at its edge.
  // 52px matches TimelineSkeleton and leaves enough room for labels such as
  // "12 PM" or "21:00" at the 320px viewport without clipping the leading digit.
  const gutterW = vpW <= 430 ? 52 : 70;
  const compact = vpW < 640;

  // The NOW pill hangs in the gutter and would print over an axis label. The value only changes when the line
  // crosses a label, so the memoised layer does not rebuild every tick.
  const hiddenTickMin = useMemo(() => {
    if (nowIndicator === null) return null;
    const nowMin = timeBounds.minMin + (nowIndicator / 100) * timeBounds.totalSlots * SLOT_MINUTES;
    const rootFontPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    return axisTickUnderNowPill(nowMin, rowHeight, rootFontPx / 16);
  }, [nowIndicator, timeBounds.minMin, timeBounds.totalSlots, rowHeight]);

  // Roving focus: one cell is the tab stop, arrow keys move between cells.
  const navCells = useMemo<GridNavCell[]>(() => {
    const cells: GridNavCell[] = [];
    visibleStages.forEach((st, col) => {
      for (const s of setsByStage.get(st.id) || []) {
        const range = setMinuteRange(s);
        if (range) cells.push({ id: s.id, col, start: range.start });
      }
    });
    return cells;
  }, [visibleStages, setsByStage]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const movedByKeyboard = useRef(false);
  const firstId = useMemo(
    () => [...navCells].sort((a, b) => a.col - b.col || a.start - b.start)[0]?.id ?? null,
    [navCells],
  );
  const tabStopId = navCells.some((c) => c.id === activeId) ? activeId : firstId;

  useEffect(() => {
    if (!movedByKeyboard.current || !tabStopId) return;
    movedByKeyboard.current = false;
    gridRef.current
      ?.querySelector<HTMLElement>(`[data-set-id="${CSS.escape(tabStopId)}"] [data-open]`)
      ?.focus();
  }, [tabStopId, gridRef]);

  const onNavKey = useCallback(
    (e: React.KeyboardEvent<HTMLElement>, from: string) => {
      if (!NAV_KEYS.has(e.key)) return;
      const next = gridNeighbour(navCells, from, e.key as GridNavKey);
      if (!next) return;
      e.preventDefault();
      movedByKeyboard.current = true;
      setActiveId(next);
    },
    [navCells],
  );

  return (
    <div
      ref={gridRef}
      className={cn('grid relative gap-0', !compact && 'min-w-[800px]')}
      role="group"
      aria-label={COPY.grid.gridLabel}
      data-day={selectedDay}
      style={{
        // The rem floors widen the columns with large text, so a short name does not break inside a word and an hour label
        // is not cut. The phone floor is the 320px column at the default font size, so two stages still fit there.
        gridTemplateColumns: `max(${gutterW}px, 2.75rem) repeat(${visibleStages.length}, ${
          compact ? `max(${twoUpColumnWidth(vpW, gutterW)}px, 8.375rem)` : 'minmax(8.75rem, 1fr)'
        })`,
        gridTemplateRows: `auto repeat(${timeBounds.totalSlots}, ${rowHeight}px)`,
      }}
    >
      {/* Empty top-left corner header cell */}
      <div
        className={cn(
          'sticky left-0 top-0 z-[11] text-center',
          'bg-bg-sticky',
          'border-b-2 border-b-[var(--color-border)]',
          'font-bold uppercase tracking-[1.5px]',
          // Mobile: smaller text, tight padding, allow wrapping
          'text-[length:var(--font-size-10)] leading-[1.2] px-0.5 py-1 whitespace-normal break-words overflow-hidden',
          // Desktop: restore full sizing
          'md:text-[length:var(--font-size-12)] md:leading-normal md:px-2 md:py-2.5',
        )}
        aria-hidden="true"
      />

      {/* Stage headers */}
      {visibleStages.map((st) => {
        const color = getStageColor(st.id);
        return (
          <div
            key={st.id}
            className={cn(
              'sticky top-0 z-10 text-center',
              // Ground colour, not bg-sticky: stageTextColor solves 4.5:1 against the app ground.
              'bg-[var(--color-bg-primary)]',
              'border-b-2 border-b-[var(--color-border)]',
              'font-bold uppercase',
              // Mobile: smaller text, tighter letter-spacing so wide tracking
              // doesn't eat the narrow column. The name clamps to 2 lines in the
              // inner span, so a third line cannot peek through the padding.
              'text-[length:var(--font-size-12)] leading-[1.15] tracking-[0.3px] px-1 py-1',
              // Desktop: restore full sizing + roomier tracking.
              'md:text-[length:var(--font-size-12)] md:leading-normal md:tracking-[1.5px] md:px-2 md:py-2.5',
              'md:whitespace-normal',
              compact && '[scroll-snap-align:none_start]',
            )}
            style={{ borderBottom: `3px solid ${color}`, color: stageTextColor(color, theme) }}
            title={st.name}
          >
            <span className="break-words [overflow-wrap:anywhere] line-clamp-2 overflow-hidden">{st.name}</span>
          </div>
        );
      })}

      {/* Static background: left-axis time labels + per-stage cells. Memoized
          so the ~hundreds of static divs don't rebuild on every parent render. */}
      <TimelineStaticLayer
        visibleStages={visibleStages}
        timeBounds={timeBounds}
        rowHeight={rowHeight}
        hiddenTickMin={hiddenTickMin}
      />

      {/* Set blocks */}
      {visibleStages.map((st, ci) => {
        const nowSlot = nowIndicator === null ? null : (nowIndicator / 100) * timeBounds.totalSlots;
        const color = getStageColor(st.id);
        const stageSets = setsByStage.get(st.id) || [];
        // A stage that is dark today would otherwise be a blank column that looks unloaded.
        if (stageSets.length === 0) {
          return (
            <div
              key={st.id}
              data-empty-stage
              className="pointer-events-none relative z-[2] px-2 pt-3 text-center text-[length:var(--font-size-12)] text-[var(--color-text-muted)]"
              style={{ gridColumn: ci + 2, gridRow: 2 }}
            >
              {COPY.grid.noSetsToday}
            </div>
          );
        }
        return stageSets.map((s) => {
          const range = setMinuteRange(s);
          if (!range) return null;
          const { start: startMin, end: endMin } = range;
          const topSlot = (startMin - timeBounds.minMin) / SLOT_MINUTES;
          const spanSlots = (endMin - startMin) / SLOT_MINUTES;
          // The block's own top edge sits 1px below its row (top-px), so the segment lines up with the line track.
          const nowOffsetPx =
            nowSlot !== null && nowSlot >= topSlot && nowSlot < topSlot + spanSlots ? (nowSlot - topSlot) * rowHeight - 1 : undefined;

          // The 44px tap floor must not run into the set that starts next on this stage.
          const nextStart = stageSets.reduce((m, o) => {
            const os = setMinuteRange(o)?.start ?? Infinity;
            return os > startMin && os < m ? os : m;
          }, Infinity);
          const maxHeightPx = nextStart === Infinity ? undefined : ((nextStart - startMin) / SLOT_MINUTES) * rowHeight - 2;

          return (
            <TimelineGridCell
              key={s.id}
              set={s}
              entrance={entranceOf(s.id)}
              stageName={st.name}
              stageColor={color}
              columnIndex={ci}
              lastColumn={ci === visibleStages.length - 1}
              topSlot={topSlot}
              spanSlots={spanSlots}
              rowHeight={rowHeight}
              maxHeightPx={maxHeightPx}
              myPick={getMyPick(s.id)}
              crew={crewBySet.get(s.id)}
              clash={clashMarks.get(s.id)}
              nowOffsetPx={nowOffsetPx}
              compact={compact}
              tabbable={s.id === tabStopId}
              onNavKey={onNavKey}
              onActivate={setActiveId}
              canPick={canPick}
              festival={currentFestival}
              onSetClick={onSetClick}
              onSavePick={onSavePick}
            />
          );
        });
      })}

      {/* Now line, drawn behind the set blocks (z-[1] < their z-[2]) so it shows only in the gaps and never cuts a title or badge. */}
      {nowIndicator !== null && (
        <div
          aria-hidden="true"
          className="relative z-[1] pointer-events-none"
          style={{ gridColumn: '2 / -1', gridRow: `2 / span ${timeBounds.totalSlots}` }}
        >
          <div
            data-testid="now-line"
            className="absolute left-0 right-0 h-[2px] opacity-80 bg-[var(--color-live-fill)] shadow-[0_0_12px_var(--color-live-ring)]"
            style={{ top: `${nowIndicator}%` }}
          />
        </div>
      )}

      {/* NOW pill and dot: above the gutter labels (z-[8] > their z-5), so the pill stays in the time gutter. */}
      {nowIndicator !== null && (
        // Spans exactly the time rows (below the auto-height sticky header), so
        // the percentage is of the rows' height and no header offset is needed.
        <div
          data-testid="now-track"
          className="relative z-[8] pointer-events-none"
          style={{ gridColumn: '2 / -1', gridRow: `2 / span ${timeBounds.totalSlots}` }}
        >
          <div className="timeline-now-label absolute left-0 h-[2px]" style={{ top: `${nowIndicator}%` }}>
            <div
              className={cn(
                'absolute -left-[5px] -top-[4px]',
                'w-2.5 h-2.5 rounded-full',
                'bg-[var(--color-live-fill)]',
                'ring-2 ring-[var(--color-bg-primary)]',
                'shadow-[0_0_10px_var(--color-live-fill)]',
              )}
            >
              <span
                className="ambient-loop absolute inset-0 rounded-full bg-[var(--color-live-fill)] animate-[timeline-now-pulse_1800ms_ease-out_infinite] motion-reduce:!animate-none"
                aria-hidden="true"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
