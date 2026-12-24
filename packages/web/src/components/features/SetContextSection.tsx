import { useEffect, useRef, useState, type RefObject }from 'react';
import { useFestivalStore } from '@festie/shared/stores';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useFestival, usePicks, useSetContext } from '@festie/shared/hooks';
import { COPY, PRIORITY_LABELS } from '@festie/shared/constants';
import { artistDisplayName, spokenSetTimeRange } from '@festie/shared/utils';
import type { SetContextEntry } from '@festie/shared/utils';
import type { FestivalSet } from '@festie/shared/types';
import PriorityIcon, { PRIORITY_COLOR } from '../ui/PriorityIcon';
import ArtistName, { RowOpenButton } from './ArtistName';
import SectionLabel from './SectionLabel';

/** "Also on <stage>" neighbours and "Playing at the same time". Each part hides when empty. */
// The same preview length as the mobile section, so the sheet does not grow past the first three overlaps.
const OVERLAP_PREVIEW_LIMIT = 3;

export default function SetContextSection({ set }: { set: FestivalSet }) {
  const { before, after, overlaps } = useSetContext(set);
  const { getStageName } = useFestival();
  const separator = useFestivalStore((s) => s.currentFestival?.b2bSeparator);
  const setDetailSet = useUIStore((s) => s.setDetailSet);
  const { getMyPick } = usePicks();
  const [showAllOverlaps, setShowAllOverlaps] = useState(false);
  const firstNewOverlap = useRef<HTMLLIElement>(null);

  // The See all button unmounts on click, so focus moves to the first overlap it revealed.
  useEffect(() => {
    if (showAllOverlaps) firstNewOverlap.current?.focus();
  }, [showAllOverlaps]);

  const stageName = (s: FestivalSet) => getStageName(s.stageId) ?? s.stageName ?? '';

  const showAll = showAllOverlaps || overlaps.length <= OVERLAP_PREVIEW_LIMIT + 1;
  const row = (e: SetContextEntry, lead?: string, focusRef?: RefObject<HTMLLIElement | null>) => {
    const artist = artistDisplayName(e.set, separator);
    const stage = stageName(e.set);
    const pick = getMyPick(e.set.id);
    return (
      <li
        key={e.set.id}
        ref={focusRef}
        tabIndex={focusRef && -1}
        className="rounded-lg focus-visible:outline-2 focus-visible:outline-accent-aqua"
      >
        <div className="relative flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 py-2 text-left hover:bg-bg-input">
          <RowOpenButton label={COPY.setContext.openA11y(artist, stage, spokenSetTimeRange(e.set), lead)} onClick={() => setDetailSet(e.set)} />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-text-primary">
              {lead && <span className="font-normal text-text-muted">{lead}: </span>}
              <ArtistName set={e.set} separator={separator} />
            </span>
            <span className="block text-xs text-text-muted">{lead ? e.time : `${stage} · ${e.time}`}</span>
          </span>
          {pick && (
            <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium" style={{ color: PRIORITY_COLOR[pick] }}>
              <PriorityIcon priority={pick} filled />
              {PRIORITY_LABELS[pick]}
            </span>
          )}
        </div>
      </li>
    );
  };

  const neighbours = [
    before && row(before, COPY.setContext.before),
    after && row(after, COPY.setContext.after),
  ].filter(Boolean);

  return (
    <>
      {neighbours.length > 0 && (
        <section aria-labelledby="set-context-stage-heading" className="mt-3">
          <SectionLabel id="set-context-stage-heading">
            {COPY.setContext.stageHeading(stageName(set))}
          </SectionLabel>
          <ul className="space-y-1">{neighbours}</ul>
        </section>
      )}
      {overlaps.length > 0 && (
        <section aria-labelledby="set-context-overlap-heading" className="mt-3">
          <SectionLabel id="set-context-overlap-heading">
            {COPY.setContext.overlapHeading}
          </SectionLabel>
          <ul className="space-y-1">
            {(showAll ? overlaps : overlaps.slice(0, OVERLAP_PREVIEW_LIMIT)).map((e, i) =>
              row(e, undefined, showAllOverlaps && i === OVERLAP_PREVIEW_LIMIT ? firstNewOverlap : undefined),
            )}
          </ul>
          {!showAll && (
            <button
              type="button"
              className="mt-1 min-h-11 px-3 text-sm font-semibold text-accent-aqua cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
              aria-label={COPY.setContext.overlapSeeAllA11y(overlaps.length)}
              onClick={() => setShowAllOverlaps(true)}
            >
              {COPY.setContext.overlapSeeAll(overlaps.length)}
            </button>
          )}
        </section>
      )}
    </>
  );
}
