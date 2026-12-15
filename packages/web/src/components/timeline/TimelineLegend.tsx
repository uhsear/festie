import { ChevronDown, Users } from 'lucide-react';
import { COPY, clashMinutes } from '@festie/shared/constants';
import { cn } from '../../lib/utils';
import PriorityIcon from '../ui/PriorityIcon';
import ClashHatch from '../ui/ClashHatch';

/**
 * Collapsible legend explaining timeline colour-coding and symbols.
 */
export default function TimelineLegend() {
  return (
    <details
      className={cn(
        'text-[length:var(--font-size-12)] text-[var(--color-text-secondary)]',
        'mx-3 mt-0.5 mb-1',
        'timeline-legend group',
      )}
    >
      <summary
        className={cn(
          'cursor-pointer inline-flex items-center gap-1',
          'min-h-11 px-3 rounded-xl',
          'bg-[var(--color-glass)]',
          'font-semibold tracking-[0.04em] uppercase type-caption',
          'select-none',
          'transition-colors duration-(--duration-fast) ease-out',
          'hover:bg-[var(--color-bg-elevated)]',
        )}
      >
        {COPY.grid.legendSummary}
        <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- list-none drops list semantics in Safari/VoiceOver */}
      <ul
        role="list"
        className={cn(
          'timeline-legend-list',
          'list-none px-[var(--space-3)] py-[var(--space-2)] mt-1.5 mb-0',
          'grid gap-1.5',
          'bg-[var(--color-glass)]',
          'border border-[var(--color-border)]',
          'rounded-md',
        )}
      >
        <li className="flex items-center gap-2 text-[length:var(--font-size-12)] leading-tight">
          <PriorityIcon priority="must" filled className="w-4 h-4 shrink-0 text-[var(--color-accent-coral)]" />
          {COPY.grid.legendMust}
        </li>
        <li className="flex items-center gap-2 text-[length:var(--font-size-12)] leading-tight">
          <PriorityIcon priority="want-to-see" filled className="w-4 h-4 shrink-0 text-[var(--color-accent-aqua)]" />
          {COPY.grid.legendWant}
        </li>
        <li className="flex items-center gap-2 text-[length:var(--font-size-12)] leading-tight">
          <PriorityIcon priority="maybe" filled className="w-4 h-4 shrink-0 text-[var(--color-accent-amber)]" />
          {COPY.grid.legendMaybe}
        </li>
        <li className="flex items-center gap-2 text-[length:var(--font-size-12)] leading-tight">
          <span
            className="flex shrink-0 items-center gap-[2px] rounded-full bg-[color-mix(in_srgb,var(--color-accent-aqua)_18%,transparent)] px-1 py-px text-[length:var(--font-size-10)] font-bold leading-none text-accent-aqua tabular-nums"
            aria-hidden="true"
          >
            <Users className="w-3 h-3" aria-hidden="true" />2
          </span>
          {COPY.grid.legendCrew}
        </li>
        <li className="flex items-center gap-2 text-[length:var(--font-size-12)] leading-tight">
          <ClashHatch className="w-3.5 h-3.5 border border-[var(--color-clash)]" />
          {COPY.clash.gridHint}
        </li>
        <li className="flex items-center gap-2 text-[length:var(--font-size-12)] leading-tight">
          <span
            className="shrink-0 text-[length:var(--font-size-10)] font-bold leading-none tabular-nums text-[var(--color-clash)]"
            aria-hidden="true"
          >
            {clashMinutes(30)}
          </span>
          {COPY.grid.legendClashMinutes}
        </li>
        <li className="flex items-center gap-2 text-[length:var(--font-size-12)] leading-tight">
          <span className="w-[18px] h-0.5 shrink-0 bg-[var(--color-live-fill)]" aria-hidden="true" />
          {COPY.grid.legendNow}
        </li>
      </ul>
    </details>
  );
}
