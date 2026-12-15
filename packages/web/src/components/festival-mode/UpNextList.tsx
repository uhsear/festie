import { SkipForward } from 'lucide-react';
import type { FestivalSet } from '@festie/shared/types';
import { artistDisplayName, fmtStartsIn, fmtZonedClock, fmtZonedWeekday, startsInIsRelative, type DayOfSet } from '@festie/shared/utils';
import ArtistName, { RowOpenButton } from '../features/ArtistName';

interface Props {
  items: DayOfSet[];
  nowMs: number;
  timeZone?: string;
  b2bSeparator?: string;
  getStageName: (stageId: string) => string | undefined;
  onOpenSet: (set: FestivalSet) => void;
  /** Which crewmates picked a set; null or absent hides the line. */
  getCrewLine?: (setId: string) => string | null;
}

/** Compact rows for the sets after the one in the hero. */
export default function UpNextList({ items, nowMs, timeZone, b2bSeparator, getStageName, onOpenSet, getCrewLine }: Props) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="fm-next-title" className="flex flex-col gap-2">
      <h2 id="fm-next-title" className="type-label font-semibold text-text-primary flex items-center gap-1">
        <SkipForward className="w-4 h-4" aria-hidden="true" />
        Up next
      </h2>
      <ul className="list-none m-0 p-0 rounded-lg border border-border bg-bg-card divide-y divide-border">
        {items.map(({ set, start }) => {
          const name = artistDisplayName(set, b2bSeparator);
          const stage = getStageName(set.stageId) || '';
          const startsIn = fmtStartsIn(start, nowMs, timeZone);
          const crewLine = getCrewLine?.(set.id);
          // Past 12 hours startsIn is already a weekday and clock, so the row shows the weekday under the time instead.
          const relative = startsInIsRelative(start, nowMs);
          return (
            <li key={set.id}>
              <div
                data-testid="fm-next-card"
                className="relative flex items-center gap-3 w-full text-left px-4 py-3 min-h-[56px] hover:bg-bg-card-hover transition-colors motion-reduce:transition-none"
              >
                <RowOpenButton
                  onClick={() => onOpenSet(set)}
                  label={`${name}${stage ? ` at ${stage}` : ''}, ${startsIn}.${crewLine ? ` ${crewLine}.` : ''} Open details`}
                />
                <span className="w-18 shrink-0">
                  <span className="block type-numeral text-text-primary">{fmtZonedClock(start, timeZone)}</span>
                  {!relative && <span className="block type-caption text-text-secondary">{fmtZonedWeekday(start, timeZone)}</span>}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block type-label text-text-primary font-semibold break-words">
                    <ArtistName set={set} separator={b2bSeparator} />
                  </span>
                  {stage && <span className="block type-caption text-text-secondary line-clamp-2 break-words">{stage}</span>}
                  {crewLine && <span className="block type-caption text-text-secondary break-words" data-testid="fm-crew-line">{crewLine}</span>}
                </span>
                {relative && <span className="type-caption text-accent-aqua tabular-nums shrink-0">{startsIn}</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
