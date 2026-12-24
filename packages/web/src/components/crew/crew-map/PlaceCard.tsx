// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { X } from 'lucide-react';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { useFestivalDataStore } from '@festie/shared/stores/festivalDataStore';
import { useFestivalUIStore } from '@festie/shared/stores/festivalUIStore';
import {
  MAP_COPY,
  locationPromptCopy,
  placeShareText,
  placeWalkLine,
  stageLineupDay,
  type Coord,
  type GeoState,
  type MapPlace,
} from '@festie/shared/utils';
import Button, { buttonClasses } from '../../ui/Button';

interface Props {
  place: MapPlace;
  selfCoord: Coord | null;
  geoState: GeoState;
  onShowWay: () => void;
  /** Present only when the caller can create a meeting point (crew members). */
  onSetMeetingPoint?: (place: MapPlace) => void;
  /** Start or retry location from the "turn on location" line. */
  onLocate: () => void;
  onClose: () => void;
}

/**
 * Place card: what a tapped stage, amenity or meeting point is, how far it is, and
 * what to do next. A non-modal dialog that shares the pursue bar's slot on the map.
 * Three plain sibling lines (name, kind, walk) so a later line can slot in between.
 */
export default function PlaceCard({
  place,
  selfCoord,
  geoState,
  onShowWay,
  onSetMeetingPoint,
  onLocate,
  onClose,
}: Props) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [copyState, setCopyState] = useState<'copied' | 'failed' | null>(null);

  // Stages with no spot yet have nowhere to lead to, so their card is as inert as on an ended festival.
  const readOnly = useFestivalReadOnly() || !!place.isGroup;
  const sets = useFestivalDataStore((s) => s.sets);
  const stageCount = useFestivalDataStore((s) => s.stages.length);
  const selectedDay = useFestivalUIStore((s) => s.selectedDay);
  // On an ended festival the lineup is the one thing left to do with a stage.
  const lineupDay =
    place.kind === 'stage' && readOnly ? stageLineupDay(place.id, stageCount, sets, selectedDay) : null;
  const showStageSets = (day: number) => {
    const { clearScheduleFilters, setActiveStages, setSelectedDay } = useFestivalUIStore.getState();
    clearScheduleFilters(); // a saved search or My picks could leave the list empty
    setActiveStages([place.id]);
    setSelectedDay(day);
  };

  useEffect(() => {
    const card = cardRef.current;
    // An ended festival's amenity has no action, so its first button is Close.
    (card?.querySelector<HTMLElement>('[data-first-action]') ?? card?.querySelector('button'))?.focus();
  }, [place.kind, place.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Escape inside another dialog closes that dialog, not this card.
      const dialog = e.target instanceof Element ? e.target.closest('[role="dialog"], [aria-modal="true"]') : null;
      if (dialog && dialog !== cardRef.current) return;
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!copyState) return;
    const t = setTimeout(() => setCopyState(null), 2000);
    return () => clearTimeout(t);
  }, [copyState]);

  const share = async () => {
    const text = placeShareText(place);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text });
      } catch {
        // The user cancelled the share sheet: nothing to do.
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopyState('copied');
    } catch (err) {
      console.warn('Could not copy the place link', err);
      setCopyState('failed');
    }
  };

  const walkLine = placeWalkLine(selfCoord, place);

  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-label={place.name}
      className="absolute inset-x-2 bottom-9 z-10 rounded-xl border bg-bg-elevated/95 px-3 py-2 shadow-lg"
      style={{ borderColor: 'var(--color-accent-aqua)' }}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 break-words text-sm font-semibold text-text-primary" title={place.name}>
            {place.name}
          </p>
          {lineupDay === null && <p className="text-xs text-text-secondary">{place.kindLabel}</p>}
          {readOnly ? null : walkLine ? (
            <p className="text-xs text-text-secondary">{walkLine}</p>
          ) : (
            <button
              type="button"
              onClick={onLocate}
              className="inline-flex min-h-11 items-center text-left text-xs text-accent-aqua underline-offset-2 hover:underline"
            >
              {locationPromptCopy(geoState)}
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 rounded p-1 min-h-11 min-w-11 inline-flex items-center justify-center text-text-muted hover:text-text-primary"
          aria-label={MAP_COPY.close}
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      {lineupDay !== null && (
        <Link
          to="/cards"
          data-first-action
          onClick={() => showStageSets(lineupDay)}
          className={buttonClasses({ variant: 'secondary', size: 'sm', className: 'mt-1' })}
        >
          {MAP_COPY.stageSets}
        </Link>
      )}
      {!readOnly && (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Button data-first-action size="sm" className="min-h-11" onClick={onShowWay}>
            {MAP_COPY.showWay}
          </Button>
          {onSetMeetingPoint && place.kind !== 'meeting-point' && (
            <Button variant="secondary" size="sm" className="min-h-11" onClick={() => onSetMeetingPoint(place)}>
              {MAP_COPY.setMeetingPoint}
            </Button>
          )}
          <Button variant="secondary" size="sm" className="min-h-11" onClick={share}>
            {MAP_COPY.share}
          </Button>
          {/* Always mounted so the result is announced: a live region inserted with its text is often skipped. */}
          <span role="status" className={copyState ? 'text-xs text-text-secondary' : 'sr-only'}>
            {copyState ? (copyState === 'copied' ? MAP_COPY.copied : MAP_COPY.copyFailed) : ''}
          </span>
        </div>
      )}
    </div>
  );
}
