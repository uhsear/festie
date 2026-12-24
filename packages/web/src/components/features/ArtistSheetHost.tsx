import { useMemo } from 'react';
import { useFestivalStore } from '@festie/shared/stores';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { useInterest } from '@festie/shared/hooks/useInterest';
import { useInterestClear } from '@festie/shared/hooks/usePickClear';
import type { Artist, Priority } from '@festie/shared/types';
import { artistLinkEntries, spotifyAttributionFor } from '@festie/shared/utils';
import { enrichArtistTarget } from '@festie/shared/utils/artistSheet';
import { COPY, genreChipLabel } from '@festie/shared/constants';
import Avatar from '../ui/Avatar';
import Sheet from '../ui/Sheet';
import SpotifyAttribution from './SpotifyAttribution';
import SetPickControl from './SetPickControl';
import { useUndoNotifier } from '../../hooks/useUndoNotifier';
import { cn } from '../../lib/utils';

export const sheetButtonClass =
  'rounded-full px-3 min-h-11 text-[length:var(--font-size-14)] font-semibold cursor-pointer ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua ';

/** The filled or empty "Interested" toggle on one act. A guest's mark stays on the device. */
export function InterestToggle({ entryId, name, onMarked }: { entryId: string; name: string; onMarked?: () => void }) {
  const { marked, toggle } = useInterest(entryId);
  const readOnly = useFestivalReadOnly();
  return (
    <button
      type="button"
      aria-pressed={marked}
      disabled={readOnly}
      aria-label={`Interested in ${name}`}
      onClick={() => {
        if (!marked) onMarked?.();
        // toggleInterest rolls the mark back and sets the store error when the write fails, so the toggle already shows the truth.
        toggle().catch(() => {});
      }}
      className={cn(
        'rounded-full border px-3 min-h-11 text-xs font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
        marked ? 'border-accent-aqua bg-accent-aqua text-[var(--text-on-light-accent)]' : 'border-border text-text-secondary hover:text-text-primary',
      )}
    >
      Interested
    </button>
  );
}

/**
 * Must, Want or Maybe on an act with no set yet: the same control and the same mark as its card, so the
 * sheet never turns a Must into Want or drops it. Clearing offers Undo, as on the card.
 */
function InterestPickRow({ entryId, name }: { entryId: string; name: string }) {
  const { priority, setPriority } = useInterest(entryId);
  const clearInterest = useInterestClear(useUndoNotifier());
  const readOnly = useFestivalReadOnly();
  const select = (next: Priority, currentlyActive: boolean) => {
    if (currentlyActive) clearInterest(entryId, name);
    // setInterestPriority rolls the mark back and sets the store error when the write fails.
    else setPriority(next).catch(() => {});
  };
  return <SetPickControl artistName={name} myPick={priority} onSelect={select} disabled={readOnly} />;
}

/** One artist's genres and links, the Spotify logo first, or one line that says there are none. */
function ArtistDetails({ artist }: { artist: Artist }) {
  const attribution = spotifyAttributionFor([artist]);
  // The logo pill already opens the artist's Spotify page.
  const links = artistLinkEntries(artist.links).filter((link) => link.url !== attribution?.href);
  if (!artist.photo && !artist.genres?.length && !attribution && links.length === 0) {
    return <span className="text-sm text-text-secondary">{COPY.artistSheet.empty}</span>;
  }
  return (
    <>
      {artist.genres && artist.genres.length > 0 && (
        <span className="text-sm text-text-secondary">{artist.genres.map(genreChipLabel).join(' · ')}</span>
      )}
      {(attribution || links.length > 0) && (
        <div className="flex flex-wrap gap-2">
          {attribution ? <SpotifyAttribution pill href={attribution.href} /> : null}
          {links.map((link) => (
            <a
              key={link.key}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${artist.name} on ${link.label}`}
              className={cn(sheetButtonClass, 'inline-flex items-center border border-border text-text-secondary')}
            >
              {link.label + ' ↗'}
            </a>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * The one artist sheet: each artist's photo, genres and links, plus the pick row for an announced
 * act. Mounted once in AppShell. Every artist name in the app opens it through useArtistSheetStore.
 */
export default function ArtistSheetHost() {
  const target = useArtistSheetStore((s) => s.target);
  const isOpen = useArtistSheetStore((s) => s.isOpen);
  const open = useArtistSheetStore((s) => s.open);
  const close = useArtistSheetStore((s) => s.close);
  const sets = useFestivalStore((s) => s.sets);
  const shown = useMemo(() => (target ? enrichArtistTarget(target, sets ?? []) : null), [target, sets]);
  return (
    <Sheet open={isOpen} onOpenChange={(next) => (next && target ? open(target) : close())} title={shown?.title ?? ''}>
      {shown && (
        <div className="flex flex-col gap-4">
          {shown.artists.map((artist, i) => (
            <div key={artist.id ?? `${artist.name}-${i}`} className="flex items-start gap-3">
              <Avatar name={artist.name} image={artist.photo} size="lg" />
              <div className="flex flex-col gap-1 min-w-0">
                {/* The dialog title already names a lone artist. A billed name such as "X (Live)" differs, so both show. */}
                {!(shown.artists.length === 1 && artist.name === shown.title) && (
                  <span className="text-base font-semibold text-text-primary">{artist.name}</span>
                )}
                <ArtistDetails artist={artist} />
              </div>
            </div>
          ))}
          {shown.entryId && (
            <div>
              <InterestPickRow entryId={shown.entryId} name={shown.title} />
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
