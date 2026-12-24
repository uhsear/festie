import type { MouseEvent, ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
// The picks sign (CONCEPT_ICON.picks), imported alone so this card does not load every concept icon.
import { ListChecks } from 'lucide-react';
import { useCrewHub } from '@festie/shared/hooks';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { artistDisplayName, crewPickCountLabel, CREW_TOP_PICKS_TITLE, type CrewMixEntry } from '@festie/shared/utils';
import { COPY } from '@festie/shared/constants';
import type { FestivalSet } from '@festie/shared/types';
import { useNow } from '../../hooks/useSetStatus';
import ArtistName from '../features/ArtistName';
import { Card } from '../ui/Card';

// Same outlined pill as the secondary Button, so a link and a button in a plan card read alike.
export const PILL_LINK =
  'inline-flex items-center justify-center min-h-11 px-4 rounded-full border border-accent-aqua/70 text-[length:var(--font-size-14)] font-semibold text-accent-aqua hover:border-accent-aqua hover:text-text-primary transition-colors duration-(--duration-med) ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua';
// One title style for every card: no rule under it, one icon tint.
export const CARD_HEADER = 'border-b-0 pb-0 mb-2';
// Sized here because without preflight an unsized h2 renders at the browser's 24px, as big as the page title.
export const CARD_TITLE = 'type-title text-text-primary';
export const CARD_ICON = 'w-5 h-5 text-text-secondary flex-shrink-0';

// A plain click opens the set panel on this page; a modified click keeps the /set/:id link for a new tab.
// Going through the deep-link route would end on the schedule and skip this plan on Back.
export function openSetInPlace(setDetailSet: (set: FestivalSet) => void, set: FestivalSet) {
  return (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    setDetailSet(set);
  };
}

/** Sets with their crew pick counts. The count opens the set. */
export function CrewMixList({ entries, verb }: { entries: CrewMixEntry[]; verb: 'picked' | 'want' }) {
  const setDetailSet = useUIStore((s) => s.setDetailSet);
  return (
    <ul className="list-none m-0 p-0 space-y-1">
      {entries.map((e) => (
        <li key={e.set.id} className="flex flex-col justify-center min-h-11 type-label">
          <span className="text-text-primary font-medium">
            <ArtistName set={e.set} />
          </span>
          <Link
            to="/set/$setId"
            params={{ setId: e.set.id }}
            onClick={openSetInPlace(setDetailSet, e.set)}
            aria-label={`${artistDisplayName(e.set)}, ${crewPickCountLabel(e.count, verb)}. Open set`}
            className="text-text-secondary hover:underline"
          >
            {crewPickCountLabel(e.count, verb)}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * The crew's top picks once the festival is over. Shows `fallback` before that, and for a crew of
 * one, which has nobody to compare with.
 */
export default function CrewTopPicksCard({
  fallback = null,
  heading: Heading = 'h2',
}: {
  fallback?: ReactNode;
  heading?: 'h2' | 'h3';
}) {
  const hub = useCrewHub(useNow());
  if (!hub.isPast || hub.memberCount < 2) return fallback;
  return (
    <Card padding="md">
      <Card.Header className={CARD_HEADER}>
        <ListChecks className={CARD_ICON} aria-hidden="true" />
        <Heading className={CARD_TITLE}>{CREW_TOP_PICKS_TITLE}</Heading>
      </Card.Header>
      <Card.Body className="space-y-2">
        {hub.howWeDid.length === 0 ? (
          <p className="type-label text-text-secondary">Your crew had no picks in common at this festival.</p>
        ) : (
          <CrewMixList entries={hub.howWeDid} verb="picked" />
        )}
        <Link to="/wrap" className={PILL_LINK}>
          {COPY.wrap.open}
        </Link>
      </Card.Body>
    </Card>
  );
}
