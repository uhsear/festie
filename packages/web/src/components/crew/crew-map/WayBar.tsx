// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useMemo, useRef, type Ref } from 'react';
import { Navigation, X } from 'lucide-react';
import {
  buildPursuit,
  formatStaleness,
  isPeerStale,
  locationPromptCopy,
  MAP_COPY,
  type Coord,
  type GeoState,
  type PursueTarget,
} from '@festie/shared/utils';
import { useAuthStore } from '@festie/shared/stores/authStore';
import type { PeerLocation, SosEntry } from '@festie/shared/types';
import Button from '../../ui/Button';
import IconButton from '../../ui/IconButton';
import PeerNudgeButton from './PeerNudgeButton';
import { unwrapAngle } from './mapMotion';

interface Props {
  /** With its live position. */
  target: PursueTarget;
  selfCoord: Coord | null;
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

/** The way to one target: an arrow, "Alex · 210 m NE · ~3 min", and what helps to find a person. */
export default function WayBar({ target, selfCoord, geoState, peer, detail, sos, onLocate, onClose, ref }: Props) {
  const selfId = useAuthStore((s) => s.user?.id);
  const pursuit = useMemo(() => (selfCoord ? buildPursuit(selfCoord, target.coord) : null), [selfCoord, target]);
  // Unwrapped bearing so the arrow crosses north by the short turn instead of spinning back.
  const arrowAngleRef = useRef(0);
  const arrowAngle = pursuit && Number.isFinite(pursuit.bearingDeg)
    ? (arrowAngleRef.current = unwrapAngle(arrowAngleRef.current, pursuit.bearingDeg))
    : arrowAngleRef.current;
  // SOS is coral; friends and places use the aqua selection accent.
  const accent = target.id.startsWith('sos:') ? 'var(--color-accent-coral)' : 'var(--color-accent-aqua)';
  // The marker says "last seen N ago"; the way bar must not read as live while it says that.
  const staleNote = peer && isPeerStale(peer.serverAt, Date.now()) ? formatStaleness(peer.serverAt) : '';

  return (
    // bottom-9 leaves the attribution button visible, and the height ends below the two zoom buttons (7rem).
    <div
      ref={ref}
      className="absolute inset-x-2 bottom-9 z-10 flex max-h-[calc(100%-9.75rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border bg-bg-card px-3 py-2 shadow-lg overflow-y-auto"
      style={{ borderColor: accent }}
    >
      {selfCoord && pursuit && Number.isFinite(pursuit.bearingDeg) ? (
        <Navigation
          className="w-7 h-7 shrink-0"
          aria-hidden="true"
          style={{
            color: accent,
            // lucide's Navigation glyph points NE (45°) at rotation 0, so
            // subtract 45° so a due-north target points straight up.
            transform: `rotate(${arrowAngle - 45}deg)`,
            transition: 'transform var(--duration-med) var(--ease-out)',
          }}
        />
      ) : (
        <Navigation className="w-7 h-7 shrink-0 text-text-muted opacity-50" aria-hidden="true" />
      )}
      {/* basis-40 keeps the text column wide; the nudge and close buttons wrap to a second row on a phone. */}
      <div className="min-w-[9rem] flex-1 basis-40">
        {/* The distance changes every fix, so it is not a live region. The map's announcer names the target once. */}
        {selfCoord && pursuit ? (
          // The name truncates; the distance, direction and time never do.
          <p className="flex min-w-0 items-baseline gap-1 text-sm text-text-primary">
            <span className="min-w-0 truncate font-semibold" title={target.label}>
              {target.label}
            </span>
            <span className="shrink-0 text-text-secondary">
              {'· '}
              {pursuit.distanceLabel}
              {pursuit.compass ? ` ${pursuit.compass}` : ''}
              {pursuit.etaLabel !== '—' ? ` · ~${pursuit.etaLabel}` : ''}
              {staleNote ? ` · ${staleNote}` : ''}
            </span>
          </p>
        ) : (
          <Button variant="quiet" onClick={onLocate} className="text-left">
            {locationPromptCopy(geoState, target.label)}
          </Button>
        )}
      </div>
      {peer && <PeerNudgeButton crewId={peer.crewId} userId={peer.userId} name={target.label} />}
      <IconButton icon={<X className="w-4 h-4" aria-hidden="true" />} label={MAP_COPY.stopShowingWay} onClick={onClose} />
      {detail && <p className="basis-full text-xs text-text-secondary">{detail}</p>}
      {sos && (sos.message || sos.userId !== selfId) && (
        <div className="flex basis-full items-center gap-3">
          {/* A long message scrolls here, so the bar never grows over the marker. */}
          <p className="max-h-12 min-w-0 flex-1 overflow-y-auto break-words text-xs text-text-primary">{sos.message}</p>
          {sos.userId !== selfId && (
            <a
              href={`https://maps.google.com/?q=${target.coord.latitude},${target.coord.longitude}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Get directions (opens in a new tab)"
              className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-accent-aqua"
            >
              Get directions
            </a>
          )}
        </div>
      )}
    </div>
  );
}
