// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useEffect, useRef, type MutableRefObject } from 'react';
import type { SosEntry } from '@festie/shared/types';
import type { PursueTarget } from '@festie/shared/utils';
import { useAuthStore } from '@festie/shared/stores/authStore';
import {
  asMarkerButton,
  popupContent,
  subEl,
  titleEl,
  type GlMarker,
  type GlRefObject,
  type MapRefObject,
  type MapStatus,
} from './mapDom';
import { cameraDuration } from './mapMotion';

/** Coords are numeric (range-checked server-side), so the URL is structurally safe; the https check is belt-and-braces. */
function setDirections(link: HTMLAnchorElement, lat: number, lng: number): void {
  const url = `https://maps.google.com/?q=${lat},${lng}`;
  if (/^https:/i.test(url)) link.setAttribute('href', url);
}

/**
 * SOS markers (emphasized; one per active SOS). Two effects, cohesive:
 *  1. build/reconcile keyed on the IDENTITY set (`sosIdsKey`) — add new, drop
 *     cleared, and frame each EXACTLY once on first appearance (fly + open);
 *  2. reposition keyed on the COORD set (`sosCoordsKey`) — slide existing
 *     markers and their directions link to the latest coord without re-flying/re-opening.
 *
 * The live `sosList` is read through a ref so both effects keep honest deps.
 */
export function useSosMarkers(
  mapRef: MapRefObject,
  glRef: GlRefObject,
  status: MapStatus,
  sosList: SosEntry[],
  sosIdsKey: string,
  sosCoordsKey: string,
  markersRef: MutableRefObject<Map<string, GlMarker>>,
  framedRef: MutableRefObject<Set<string>>,
  selectPursue: (next: PursueTarget) => void,
): void {
  const sosListRef = useRef(sosList);
  sosListRef.current = sosList;
  const linksRef = useRef(new WeakMap<GlMarker, HTMLAnchorElement>());

  // ── Build / reconcile (identity set) ──
  useEffect(() => {
    const map = mapRef.current;
    const gl = glRef.current;
    if (status !== 'ready' || !map || !gl) return;

    const markers = markersRef.current;
    const list = sosListRef.current;
    const present = new Set(list.filter((s) => s.position).map((s) => s.userId));

    // Remove markers for SOS that cleared (and forget their framed flag so a
    // later re-raise from the same user frames again).
    for (const [uid, marker] of markers) {
      if (!present.has(uid)) {
        marker.remove();
        markers.delete(uid);
        framedRef.current.delete(uid);
      }
    }

    // Add a marker for each newly-present SOS.
    for (const s of list) {
      if (!s.position || markers.has(s.userId)) continue;
      const { lat, lng } = s.position;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const el = document.createElement('div');
      el.className = 'festie-sos-marker';
      el.setAttribute('aria-label', `SOS from ${s.username}`);
      el.textContent = '!';
      const link = document.createElement('a');
      setDirections(link, lat, lng);
      link.className = 'festie-sos-link';
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
      link.textContent = 'Get directions';
      link.setAttribute('aria-label', 'Get directions (opens in a new tab)');
      // Directions to your own position are no use to the raiser.
      const isMine = s.userId === useAuthStore.getState().user?.id;
      const popupEl = popupContent([
        titleEl(`SOS: ${s.username} needs help`, 'festie-sos-title'),
        s.message ? subEl(s.message) : null,
        isMine ? null : link,
      ]);
      const marker = new gl.Marker({ element: el })
        .setLngLat([lng, lat])
        .setPopup(new gl.Popup({ offset: 18, closeButton: false }).setDOMContent(popupEl))
        .addTo(map);
      // Tapping the SOS marker pursues it (arrow + ETA toward the person in need).
      const sosTarget: PursueTarget = {
        id: `sos:${s.userId}`,
        label: `${s.username} — SOS`,
        coord: { latitude: lat, longitude: lng },
      };
      asMarkerButton(el, () => selectPursue(sosTarget), marker);
      markers.set(s.userId, marker);
      linksRef.current.set(marker, link);
      // Open the popup + fly to it ONCE on first appearance so it's impossible to
      // miss. Subsequent coord ticks reposition via the effect below — they never
      // re-fly or re-open. With several at once the last-framed wins the camera.
      if (!framedRef.current.has(s.userId)) {
        framedRef.current.add(s.userId);
        marker.togglePopup();
        map.flyTo({ center: [lng, lat], zoom: 15, duration: cameraDuration() });
      }
    }
  }, [status, sosIdsKey, selectPursue, mapRef, glRef, markersRef, framedRef]);

  // ── Reposition (coord ticks only — no re-fly/re-open) ──
  useEffect(() => {
    if (status !== 'ready') return;
    const markers = markersRef.current;
    for (const s of sosListRef.current) {
      if (!s.position) continue;
      const marker = markers.get(s.userId);
      if (!marker) continue;
      const { lat, lng } = s.position;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      marker.setLngLat([lng, lat]);
      const link = linksRef.current.get(marker);
      if (link) setDirections(link, lat, lng);
    }
  }, [status, sosCoordsKey, markersRef]);
}
