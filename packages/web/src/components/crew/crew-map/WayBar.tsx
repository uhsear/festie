// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useRef, type Ref } from 'react';
import { Navigation, X } from 'lucide-react';
import {
  buildPursuit,
  formatDistance,
  formatStaleness,
  isPeerStale,
  locationPromptCopy,
  MAP_COPY,
  type GeoState,
  type PursueTarget,
} from '@festie/shared/utils';
import { arrowTrust, MAX_ARRIVE_ERROR_M, positionErrorM } from '@festie/shared/utils/guide';
import type { GuidePlace } from '@festie/shared/utils/guideTargets';
import { guideWords, troubleFor } from '@festie/shared/utils/guideWords';
import type { MapDockInput } from '@festie/shared/utils/mapDock';
import { useAuthStore } from '@festie/shared/stores/authStore';
import type { PeerLocation, SosEntry } from '@festie/shared/types';
import { cn } from '../../../lib/utils';
import Button from '../../ui/Button';
import IconButton from '../../ui/IconButton';
import PeerNudgeButton from './PeerNudgeButton';
import { unwrapAngle } from './mapMotion';
import { deviceUnits } from './useMapGuide';

interface Props {
  /** With its live position. */
  target: PursueTarget;
  /** What the guide knows about the target: how old its position is, and how wide. Null for a place, and for your own SOS. */
  place: GuidePlace | null;
  fix: MapDockInput['fix'];
  nowMs: number;
  geoState: GeoState;
  /** The friend, when the target is one. */
  peer?: PeerLocation;
  /** One small line about the friend. */
  detail?: string;
  /** The call, when the target is an SOS. */
  sos?: SosEntry;
  onLocate: () => void;
  onClose: () => void;
  ref?: Ref<HTMLDivElement>;
}

/** The distance and the words, by the rules of the guide. `firm` is false when either position is old or wide. */
function wayFacts(target: PursueTarget, place: GuidePlace | null, fix: NonNullable<Props['fix']>, nowMs: number) {
  const pursuit = buildPursuit(fix, target.coord);
  const { distanceM } = pursuit;
  const { accuracyM = 0, driftMs = 0 } = place ?? {};
  const fixAgeMs = Math.max(0, nowMs - fix.atMs);
  const errorM = positionErrorM(fix.accuracyM, fixAgeMs, accuracyM);
  const targetErrorM = positionErrorM(fix.accuracyM, fixAgeMs, accuracyM, driftMs);
  // The arrow has the exact bearing and the map has north at the top, so only the two positions can be wrong.
  const { trust, cause } = arrowTrust('sure', 0, distanceM, targetErrorM, fixAgeMs, driftMs, accuracyM);
  const trouble = troubleFor({
    trust, cause, fixAgeMs, usable: true, source: 'compass', hasCompass: true, level: 3,
    selfErrorM: errorM, targetErrorM, targetAccuracyM: accuracyM,
  });
  const arrived = pursuit.arrived && trouble !== 'old-fix' && targetErrorM <= MAX_ARRIVE_ERROR_M;
  const words = guideWords({
    kind: place?.kind ?? 'amenity', name: place?.name ?? target.label, trust, turn: 'ahead', cardinal: null, distanceM, errorM,
    trouble: arrived ? null : trouble, fixAgeMs, units: deviceUnits(),
    targetAgeMs: place?.ageMs, targetDriftMs: driftMs, targetLive: place?.live, targetAccuracyM: accuracyM,
  });
  return { pursuit, trust, firm: arrived || trust === 'sure', words };
}

/** The way to one target: an arrow, "Alex · 210 m NE · ~3 min", and what helps to find a person. */
export default function WayBar({ target, place, fix, nowMs, geoState, peer, detail, sos, onLocate, onClose, ref }: Props) {
  const selfId = useAuthStore((s) => s.user?.id);
  const way = fix && wayFacts(target, place, fix, nowMs);
  const bearing = way && way.trust !== 'none' ? way.pursuit.bearingDeg : NaN;
  // Unwrapped bearing so the arrow crosses north by the short turn instead of spinning back.
  const arrowAngleRef = useRef(0);
  const arrowAngle = Number.isFinite(bearing)
    ? (arrowAngleRef.current = unwrapAngle(arrowAngleRef.current, bearing))
    : arrowAngleRef.current;
  // SOS is coral; friends and places use the aqua selection accent.
  const isSos = target.id.startsWith('sos:');
  const accent = isSos ? 'var(--color-accent-coral)' : 'var(--color-accent-aqua)';
  const name = target.label.replace(/ — SOS$/, '');
  // The marker says "last seen N ago"; the way bar must not read as live while it says that.
  const staleNote = peer && isPeerStale(peer.serverAt, nowMs) ? formatStaleness(peer.serverAt) : '';
  const notes = way ? [way.words.trouble, isSos && place ? way.words.info?.text : null].filter(Boolean) : [];

  return (
    // bottom-9 leaves the attribution button visible, and the height ends below the two zoom buttons (7rem).
    <div
      ref={ref}
      className="absolute inset-x-2 bottom-9 z-10 flex max-h-[calc(100%-9.75rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border bg-bg-card px-3 py-2 shadow-lg overflow-y-auto"
      style={{ borderColor: accent }}
    >
      {Number.isFinite(bearing) ? (
        <Navigation
          className={cn('w-7 h-7 shrink-0', !way?.firm && 'text-text-muted opacity-50')}
          aria-hidden="true"
          style={{
            color: way?.firm ? accent : undefined,
            // lucide's Navigation glyph points NE (45°) at rotation 0, so
            // subtract 45° so a due-north target points straight up.
            transform: `rotate(${arrowAngle - 45}deg)`,
            transition: 'transform var(--duration-med) var(--ease-out)',
          }}
        />
      ) : (
        <Navigation className="w-7 h-7 shrink-0 text-text-muted opacity-50" aria-hidden="true" />
      )}
      {/* The basis keeps the text wide: beside a nudge button the buttons wrap to a second row on a phone, "close" alone does not. */}
      <div className="min-w-[min(9rem,100%)] flex-1 basis-36">
        {/* The distance changes every fix, so it is not a live region. The map's announcer names the target once. */}
        {way ? (
          // The name truncates; "SOS" and the distance never do. With large text the distance goes to a second line.
          <p className="flex min-w-0 flex-wrap items-baseline gap-x-1 text-sm text-text-primary">
            {isSos && <span className="shrink-0 font-semibold">SOS</span>}
            <span className="min-w-0 truncate font-semibold" title={name}>
              {name}
            </span>
            <span className="min-w-0 text-text-secondary">
              {'· '}
              {way.firm ? way.pursuit.distanceLabel : `about ${formatDistance(way.pursuit.distanceM)}`}
              {way.pursuit.compass && way.trust !== 'none' ? ` ${way.pursuit.compass}` : ''}
              {way.firm && way.pursuit.etaLabel !== '—' ? ` · ~${way.pursuit.etaLabel}` : ''}
              {staleNote ? ` · ${staleNote}` : ''}
            </span>
          </p>
        ) : (
          <Button variant="quiet" onClick={onLocate} className="min-w-0 max-w-full wrap-anywhere text-left">
            {locationPromptCopy(geoState, target.label)}
          </Button>
        )}
      </div>
      {peer && <PeerNudgeButton crewId={peer.crewId} userId={peer.userId} name={target.label} />}
      <IconButton icon={<X className="w-4 h-4" aria-hidden="true" />} label={MAP_COPY.stopShowingWay} onClick={onClose} />
      {notes.map((note) => <p key={note as string} className="min-w-0 basis-full break-words text-xs text-text-primary">{note}</p>)}
      {detail && <p className="min-w-0 basis-full break-words text-xs text-text-secondary">{detail}</p>}
      {sos && (sos.message || sos.userId !== selfId) && (
        <div className="flex min-w-0 basis-full flex-wrap items-center gap-x-3">
          {/* A long message scrolls here, so the bar never grows over the marker. With large text the link goes below it. */}
          <p className="max-h-12 min-w-0 flex-1 basis-32 overflow-y-auto break-words text-xs text-text-primary">{sos.message}</p>
          {sos.userId !== selfId && (
            <a
              href={`https://maps.google.com/?q=${target.coord.latitude},${target.coord.longitude}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Get directions (opens in a new tab)"
              className="inline-flex min-h-11 items-center text-sm font-semibold text-accent-aqua"
            >
              Get directions
            </a>
          )}
        </div>
      )}
    </div>
  );
}
