import React, { memo } from 'react';
import { Link } from '@tanstack/react-router';
import { artistDisplayName, formatTime } from '@festie/shared/utils';
import { PRIORITY_SYMBOLS } from '@festie/shared/constants';
import type { FestivalSet, Priority } from '@festie/shared/types';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { stageTextColor } from '../ui/StageBadge';
import CompareCell from './CompareCell';
import ArtistName from '../features/ArtistName';

interface ColumnProfile {
  /** Profile id; keys `picks`. */
  id: string;
  isMe: boolean;
}

interface CompareRowProps {
  set: FestivalSet;
  mine: Priority | undefined;
  /** Every column's pick, keyed by profile id. */
  picks: Record<string, Priority | undefined>;
  topPriority: Priority;
  columns: ColumnProfile[];
  stageColor: string;
  stageName: string;
  isConsensus: boolean;
  b2bSeparator?: string;
  /** A rejected promise means the save failed. */
  onAdd?: (setId: string, priority: Priority, artist: string) => void | Promise<unknown>;
}

export default memo(function CompareRow({
  set,
  mine,
  picks,
  topPriority,
  columns,
  stageColor,
  stageName,
  isConsensus,
  b2bSeparator,
  onAdd,
}: CompareRowProps) {
  const theme = useUIStore((s) => s.theme);
  const start = formatTime(set.startTime);
  const end = formatTime(set.endTime);
  // A set with no start is TBA; one with no end shows its start alone.
  const timeRange = start ? (end ? `${start}–${end}` : start) : 'TBA';
  const pickedCount = columns.filter((c) => picks[c.id]).length;
  const artist = artistDisplayName(set, b2bSeparator);
  return (
    <tr>
      <th scope="row" className="sticky left-0 bg-bg-primary z-10 py-3 lg:py-1 pr-3 align-top text-left pl-2.5 border-t border-border">
        {/* From lg the set reads on one line, so more rows fit; a long name wraps the rest under it. */}
        <div className="lg:flex lg:flex-wrap lg:items-center lg:gap-x-3">
          {/* The clamp clips overflow, and this block hugs the name: lift it so the keyboard focus ring shows. */}
          <div className="min-w-0 font-semibold text-text-primary break-words [overflow-wrap:anywhere] line-clamp-2 lg:has-focus-visible:line-clamp-none">
            <ArtistName set={set} separator={b2bSeparator} />
          </div>
          <Link
            to="/set/$setId"
            params={{ setId: set.id }}
            className="block min-h-11 lg:inline-flex lg:items-center text-xs text-text-secondary underline underline-offset-2 hover:text-text-primary"
          >
            {timeRange}
            <span className="sr-only">, open {artist} set</span>
          </Link>
          <div className="text-xs" style={{ color: stageTextColor(stageColor, theme) }}>
            {stageName}
          </div>
          {/* Overlap (aqua) once 2+ crew picked the set; a lone pick stays neutral. */}
          <div
            className={`mt-1 lg:mt-0 inline-block type-caption px-1.5 py-0.5 rounded font-semibold ${
              pickedCount >= 2 ? 'bg-accent-aqua/15 text-accent-aqua' : 'bg-[var(--color-overlay-2)] text-text-muted'
            }`}
            data-testid="compare-picked-count"
          >
            {pickedCount} of {columns.length} picked
            {isConsensus ? ' · everyone' : ''}
          </div>
        </div>
      </th>
      {columns.map((c) => (
        <CompareCell
          key={c.id}
          priority={picks[c.id]}
          onAdd={c.isMe && !mine && onAdd ? () => onAdd(set.id, topPriority, artist) : undefined}
          label={`Add ${artist} as ${PRIORITY_SYMBOLS[topPriority].label}`}
        />
      ))}
    </tr>
  );
});
