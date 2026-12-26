import { useEffect, useReducer, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { AlertCircle, ArrowUp } from 'lucide-react';
import { useAuthStore } from '@festie/shared/stores';
import { useFestivalDataStore } from '@festie/shared/stores/festivalDataStore';
import { useActiveSos, useLiveLocationCrewSync } from '@festie/shared/hooks';
import { sosHeadline, sosPillParts, sosSeenLabel, sosStageName, sosWhen } from '@festie/shared/utils';
import { ACTIVE_SOS_COPY } from '@festie/shared/constants';
import { duration } from '@festie/shared/tokens';
import { cn } from '../../lib/utils';
import { useMediaQuery } from '../../hooks/useMediaQuery';

/**
 * App-wide SOS banner: a card in filled coral (the AA-safe strong fill) under the
 * header on every screen while any crew member's SOS is active. It cannot be
 * dismissed; it clears when the SOS does. The whole card is one button to the crew Meet tab
 * in Map view, aimed at the newest raiser; on the festival map it opens the raiser there,
 * and your own SOS opens its card. Its slot is 48px tall from the first
 * render, so shrinking to the pill never moves the content below it mid-tap.
 * A new raiser flashes it twice (never under reduced motion). After that it
 * shrinks to a pill with the name and the minutes at the right edge, so the picker and filters under it
 * stay tappable for as long as the SOS lasts.
 */
const FULL_WIDTH_MS = duration.slow * 2 + 2_000;

export default function SosBanner() {
  useLiveLocationCrewSync();
  const entries = useActiveSos();
  const selfId = useAuthStore((s) => s.user?.id);
  const stages = useFestivalDataStore((s) => s.stages);
  const navigate = useNavigate();
  // Re-render each minute so "SOS 4m ago" stays true.
  const [, tick] = useReducer((n: number) => n + 1, 0);
  const active = entries.length > 0;
  useEffect(() => {
    if (!active) return;
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, [active]);

  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const flashRef = useRef<HTMLSpanElement>(null);
  const newest = entries[0];
  const arrivalKey = newest ? `${newest.userId}|${newest.raisedAt}` : null;
  useEffect(() => {
    if (!arrivalKey || reducedMotion) return;
    flashRef.current?.animate?.([{ opacity: 0 }, { opacity: 0.6 }, { opacity: 0 }], {
      duration: duration.slow,
      iterations: 2,
    });
  }, [arrivalKey, reducedMotion]);

  const [compact, setCompact] = useState(false);
  useEffect(() => {
    if (!arrivalKey) return;
    setCompact(false);
    const id = setTimeout(() => setCompact(true), FULL_WIDTH_MS);
    return () => clearTimeout(id);
  }, [arrivalKey]);

  if (!newest) return null;
  const headline = sosHeadline(entries, selfId);
  const stage = sosStageName(entries, stages, selfId);
  const own = newest.userId === selfId;
  const nameLength = own ? 0 : newest.username.length;
  const seen = own ? sosSeenLabel(newest) : null;
  const when = sosWhen(entries) + (stage ? `, by ${stage}` : '') + (seen ? `. ${seen}` : '');
  const [pillName, pillRest] = sosPillParts(entries, selfId);
  const find = () => {
    // The page shows the call now, so the big card makes room for it.
    setCompact(true);
    const search = { sos: newest.userId };
    // The festival map shows the call itself, so whoever has it open stays there.
    const onMap = !own && !!newest.position && window.location.pathname === '/map';
    return onMap ? navigate({ to: '/map', search }) : navigate({ to: '/crew', search });
  };

  return (
    <>
    {/* Announced once: the text holds no clock, so it changes only when the set of SOS raisers changes. It is then a new
        element beside the slot, because a dialog that opened in between hides the old one from a screen reader.
        aria-live on the slot would also keep it heard, but VoiceOver speaks an alert with aria-live twice. */}
    <div key={headline} role="alert" className="sr-only">
      {headline}
    </div>
    {/* The slot reserves the height of the pill from the first render, so compaction changes no layout. The card of the
        first seconds lies over the page. data-sos puts it above everything else (components.css). */}
    <div className="relative mt-2 h-12 shrink-0" data-sos data-testid="sos-banner">
      <div className={cn('absolute top-0', compact ? 'right-2' : 'inset-x-0')}>
        <button
          type="button"
          onClick={() => void find()}
          aria-label={`${headline}, ${when}. ${own ? ACTIVE_SOS_COPY.ownHint : newest.position ? 'Guide me. Open the map to find them' : 'Open crew to find them'}`}
          className={cn(
            'relative overflow-hidden bg-accent-coral-strong text-left text-sm',
            compact
              ? 'flex min-h-11 max-w-full items-center gap-2 rounded-full px-4 py-1 font-semibold'
              : 'flex w-full flex-col rounded-xl',
            'text-text-on-accent hover:bg-[var(--color-accent-coral-strong-hover)] transition-colors motion-reduce:transition-none',
          )}
        >
          {compact ? (
            <>
              <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
              {/* With a long name or large text the rest goes to a second line. Only the name is ever cut. */}
              <span className="flex min-w-0 flex-wrap gap-x-1 leading-tight tabular-nums">
                <span className="truncate">{pillName}</span>
                <span>{pillRest}</span>
              </span>
            </>
          ) : (
            <>
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {/* Only the name is ever cut. With large text a very long one would push the button under the tab bar, so the
                    sides of the card are in px too. components.css has them, and fits a low window. */}
                <span className="type-display-sm flex flex-wrap">
                  <span className="line-clamp-2">{headline.slice(0, nameLength)}</span>
                  <span>{headline.slice(nameLength)}</span>
                </span>
                <span className="block tabular-nums">{when}</span>
              </span>
              <span className="flex shrink-0 items-center justify-center gap-2 rounded-full bg-text-on-accent text-base font-bold text-black">
                {!own && newest.position && <ArrowUp className="h-5 w-5" aria-hidden="true" />}
                <span>{own ? ACTIVE_SOS_COPY.ownAction : newest.position ? 'Guide me' : 'Open Crew'}</span>
              </span>
            </>
          )}
          <span
            ref={flashRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-accent-coral opacity-0"
          />
        </button>
      </div>
    </div>
    </>
  );
}
