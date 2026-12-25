import React, { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { ChevronDown } from 'lucide-react';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import {
  fmtZonedClock,
  formatGapLength,
  type CrewTogether,
  type FreeSlot,
} from '@festie/shared/utils';
import ArtistName from '../features/ArtistName';
import { buttonClasses } from '../ui/Button';
import { cn } from '../../lib/utils';

interface CompareSummaryProps {
  columns: Array<{ profileId: string; name: string; isMe: boolean; color: string }>;
  freeTogether: FreeSlot[];
  together: CrewTogether[];
  timeZone: string | undefined;
}

const LIMIT = 3;

/** Shows the first few entries of a long list, with a disclosure for the rest. */
function Limited<T>({ items, label, children }: { items: T[]; label: string; children: (shown: T[]) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const capped = items.length > LIMIT;
  return (
    <>
      {children(capped && !open ? items.slice(0, LIMIT) : items)}
      {capped && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-accent-aqua underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
        >
          {open ? `Show fewer ${label}` : `Show all ${items.length} ${label}`}
        </button>
      )}
    </>
  );
}

/**
 * Colour key for the compare columns, over one closed row. Open, the row lists the gaps
 * where nobody in the crew has a pick, and the sets they see together.
 */
export default function CompareSummary({ columns, freeTogether, together, timeZone }: CompareSummaryProps) {
  const [open, setOpen] = useState(false);
  const readOnly = useFestivalReadOnly();
  const names = (ids: string[]) =>
    ids
      .map((id) => columns.find((c) => c.profileId === id))
      .map((c) => (c?.isMe ? 'You' : (c?.name ?? 'Crew member')))
      .join(', ');
  const hasLists = freeTogether.length > 0 || together.length > 0;
  const heading =
    together.length === 0 ? 'Free times' : freeTogether.length === 0 ? 'Sets together' : 'Free times and sets together';

  return (
    <section className={cn('mb-3 rounded-lg border border-glass-border bg-bg-card px-3 pt-3', open || !hasLists ? 'pb-3' : 'pb-1')}>
      <ul aria-label="Crew colour key" className="flex flex-wrap gap-x-4 gap-y-1">
        {columns.map((c) => (
          <li key={c.profileId} className="flex items-center gap-1.5 text-xs text-text-secondary">
            <span
              className="inline-block h-[10px] w-[10px] shrink-0 rounded-full"
              style={{ background: c.color }}
              aria-hidden="true"
            />
            <span className="min-w-0 [overflow-wrap:anywhere]">{c.isMe ? 'You' : c.name}</span>
          </li>
        ))}
      </ul>

      {hasLists && (
        <h2 className="mt-2 text-sm font-bold text-text-primary">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="flex min-h-11 w-full items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
          >
            <span className="min-w-0 flex-1">{heading}</span>
            <ChevronDown className={cn('h-4 w-4 shrink-0 text-text-secondary transition-transform', open && 'rotate-180')} aria-hidden="true" />
          </button>
        </h2>
      )}

      {open && hasLists && (
        <div className="mt-2 space-y-3">
          {freeTogether.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-text-primary">Everyone free</h3>
              <p className="text-xs text-text-muted mt-0.5">Nobody in the crew has a pick then.</p>
              <Limited items={freeTogether} label="free times">
                {(shown) => (
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {shown.map((slot) => (
                      <li
                        key={slot.startMs}
                        className="rounded-full bg-[var(--color-overlay-2)] border border-border-light px-3 py-1 text-xs font-semibold text-text-primary"
                      >
                        {fmtZonedClock(slot.startMs, timeZone)} – {fmtZonedClock(slot.endMs, timeZone)} ·{' '}
                        {formatGapLength(slot.minutes)}
                      </li>
                    ))}
                  </ul>
                )}
              </Limited>
              {!readOnly && (
                <Link
                  to="/crew"
                  search={{ tab: 'find' }}
                  className={buttonClasses({ variant: 'secondary', size: 'sm', className: 'mt-2' })}
                >
                  Add meeting point
                </Link>
              )}
            </div>
          )}

          {together.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-text-primary">Sets together</h3>
              <p className="text-xs text-text-muted mt-0.5">Sets you can see as a group, with no clash.</p>
              <Limited items={together} label="sets">
                {(shown) => (
                  <ul className="mt-2 space-y-1">
                    {shown.map((t) => (
                      <li key={t.set.id} className="text-xs text-text-secondary">
                        <span className="font-semibold text-text-primary">
                          <ArtistName set={t.set} />
                        </span> ·{' '}
                        {fmtZonedClock(t.startMs, timeZone)} · {names(t.memberIds)}
                      </li>
                    ))}
                  </ul>
                )}
              </Limited>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
