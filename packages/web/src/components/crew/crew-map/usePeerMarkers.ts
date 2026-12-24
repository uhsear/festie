// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useEffect, useRef, type MutableRefObject } from 'react';
import { FIND_FRIEND_COPY } from '@festie/shared/constants';
import {
  formatBatteryLabel,
  formatShareWindow,
  getInitials,
  headingToArrow,
  isPeerStale,
  nearStageName,
  type MapPin,
  type PursueTarget,
} from '@festie/shared/utils';
import type { PeerLocation } from '@festie/shared/types';
import {
  asMarkerButton,
  popupContent,
  relAge,
  subEl,
  titleEl,
  type GlMarker,
  type GlRefObject,
  type MapRefObject,
  type MapStatus,
} from './mapDom';
import { accuracyDistance } from './useSelfMarker';

interface PeerEntry {
  marker: GlMarker;
  el: HTMLElement;
  popup: ReturnType<GlMarker['getPopup']>;
  target: PursueTarget;
  /** What the marker shows now, so a peer that did not change skips the DOM writes. */
  signature: string;
}

/**
 * Live peer markers (one persistent marker per peer, relabelled per tick so
 * staleness stays honest). The
 * peers array is read through a ref so the effect deps stay honest
 * (`[status, peersKey, selectPursue]`) without an exhaustive-deps suppression.
 */
export function usePeerMarkers(
  mapRef: MapRefObject,
  glRef: GlRefObject,
  status: MapStatus,
  peers: PeerLocation[],
  peersKey: string,
  stagePins: MapPin[],
  stagesKey: string,
  markersRef: MutableRefObject<GlMarker[]>,
  selectPursue: (next: PursueTarget) => void,
): void {
  const peersRef = useRef(peers);
  peersRef.current = peers;
  const stagePinsRef = useRef(stagePins);
  stagePinsRef.current = stagePins;
  const entriesRef = useRef(new Map<string, PeerEntry>());
  const entriesMapRef = useRef<unknown>(null);

  useEffect(() => {
    const map = mapRef.current;
    const gl = glRef.current;
    if (status !== 'ready' || !map || !gl) return;

    // A rebuilt map (theme change) drops its markers, so start the entries over.
    if (entriesMapRef.current !== map) {
      entriesRef.current.clear();
      entriesMapRef.current = map;
    }
    // Markers persist per userId: a new fix moves and relabels the same element, so
    // keyboard focus and an open popup survive a friend walking. Only a vanished
    // peer removes its marker.
    const live = new Set(peersRef.current.map((p) => p.userId));
    for (const [userId, entry] of entriesRef.current) {
      if (live.has(userId)) continue;
      entry.marker.remove();
      entriesRef.current.delete(userId);
    }

    const now = Date.now();
    for (const peer of peersRef.current) {
      const rel = relAge(peer.serverAt);
      const stale = isPeerStale(peer.serverAt, now);
      const near = nearStageName({ latitude: peer.lat, longitude: peer.lng }, stagePinsRef.current);
      const nearCopy = near ? FIND_FRIEND_COPY.nearStage(near) : null;
      const name = peer.username || 'Crew member';
      const initials = getInitials(peer.username || 'User') || '?';
      const target: PursueTarget = {
        id: `peer:${peer.userId}`,
        label: name,
        coord: { latitude: peer.lat, longitude: peer.lng },
      };
      const batteryLabel = !stale ? (formatBatteryLabel(peer.battery) ?? null) : null;
      const lowPower = !stale && peer.lowPower === true;
      const windowLabel = !stale ? formatShareWindow(peer.expiresAt, now) : null;
      const signature = JSON.stringify([
        peer.lat,
        peer.lng,
        name,
        initials,
        stale,
        rel,
        nearCopy,
        peer.heading,
        peer.accuracy,
        batteryLabel,
        lowPower,
        windowLabel,
      ]);
      let entry = entriesRef.current.get(peer.userId);
      if (!entry) {
        const el = document.createElement('div');
        // Set before the Marker is made: it adds its own classes, and those place the pin.
        el.className = 'festie-peer-marker';
        const popup = new gl.Popup({ offset: 16, closeButton: false });
        const marker = new gl.Marker({ element: el }).setLngLat([peer.lng, peer.lat]).setPopup(popup).addTo(map);
        const created: PeerEntry = { marker, el, popup, target, signature: '' };
        entry = created;
        // Click/Enter selects this peer as the pursue target (arrow + ETA toward
        // them). Tapping the same target again clears it (handled in selectPursue).
        asMarkerButton(el, () => selectPursue(created.target), marker);
        entriesRef.current.set(peer.userId, entry);
      }
      if (entry.signature === signature) continue;
      entry.signature = signature;
      entry.target = target;
      entry.marker.setLngLat([peer.lng, peer.lat]);
      const el = entry.el;
      // Stale (Snap Map-style): desaturated, no pulse, "last seen N ago" chip.
      el.classList.toggle('festie-peer-marker--stale', stale);
      el.setAttribute('aria-label', `${name} — ${stale ? `last seen ${rel}` : `live location, ${rel}`}${nearCopy ? `, ${nearCopy}` : ''}`);
      // Pulsing ring (CSS ::before) + initials, then a chip for stale peers. All
      // text via textContent keeps it injection-safe.
      const iniEl = document.createElement('span');
      iniEl.textContent = initials;
      const children: HTMLElement[] = [iniEl];
      // Phase 4C: direction-of-travel pointer — a caret rotated by the GPS course.
      // Only for live peers with a real heading (a stationary fix reports none).
      const arrowGlyph = stale ? null : headingToArrow(peer.heading);
      if (arrowGlyph && typeof peer.heading === 'number') {
        const dir = document.createElement('span');
        dir.className = 'festie-peer-heading';
        dir.setAttribute('aria-hidden', 'true');
        dir.textContent = '▲';
        dir.style.transform = `translateX(-50%) rotate(${peer.heading}deg)`;
        children.push(dir);
      }
      if (stale) {
        const chip = document.createElement('span');
        chip.className = 'festie-peer-chip';
        chip.textContent = rel;
        children.push(chip);
      }
      el.replaceChildren(...children);
      const acc =
        typeof peer.accuracy === 'number' && peer.accuracy > 0 ? subEl(`±${accuracyDistance(peer.accuracy)}`) : null;
      // Phase 4C popup chips: heading arrow, battery ("8% — regroup"), and the
      // remaining share window ("sharing ends in Nm"). Each omitted when absent.
      const headingLabel = arrowGlyph ? subEl(`Heading ${arrowGlyph}`) : null;
      const batteryEl = batteryLabel ? subEl(`Battery ${batteryLabel}`) : null;
      // Low-power cue (#5): mirrors the mobile OfflineMap "Low power" chip —
      // shown next to the battery chip when the sharer's device is in battery-saver
      // mode. Omitted for stale peers and when the flag is absent.
      const lowPowerEl = lowPower ? subEl('Low power') : null;
      const windowEl = windowLabel ? subEl(windowLabel) : null;
      entry.popup.setDOMContent(
        popupContent([
          titleEl(name),
          subEl(stale ? `Last seen ${rel}` : `Live · ${rel}`),
          nearCopy ? subEl(nearCopy) : null,
          headingLabel,
          batteryEl,
          lowPowerEl,
          windowEl,
          acc,
        ]),
      );
    }
    markersRef.current = [...entriesRef.current.values()].map((e) => e.marker);
  }, [status, peersKey, stagesKey, selectPursue, mapRef, glRef, markersRef]);
}
