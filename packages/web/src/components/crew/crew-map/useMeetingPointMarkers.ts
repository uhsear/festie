// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useEffect, useRef, type MutableRefObject } from 'react';
import type { MapPin as Pin } from '@festie/shared/utils';
import { asMarkerButton, type GlMarker, type GlRefObject, type MapRefObject, type MapStatus } from './mapDom';

/**
 * Meeting-point markers. Rebuilt when any pin field changes (via `pinsKey`);
 * the live pin array is read through a ref so the effect's deps stay honest
 * (`[status, pinsKey]`) without an exhaustive-deps suppression. A tap or
 * Enter/Space calls `onSelectPlace`; without it (authoring) the marker adds no
 * listener, so a tap still reaches the map click.
 */
export function useMeetingPointMarkers(
  mapRef: MapRefObject,
  glRef: GlRefObject,
  status: MapStatus,
  pins: Pin[],
  pinsKey: string,
  markersRef: MutableRefObject<GlMarker[]>,
  onSelectPlace?: (pin: Pin) => void,
): void {
  const pinsRef = useRef(pins);
  pinsRef.current = pins;
  const selectRef = useRef(onSelectPlace);
  selectRef.current = onSelectPlace;

  useEffect(() => {
    const map = mapRef.current;
    const gl = glRef.current;
    if (status !== 'ready' || !map || !gl) return;

    for (const m of markersRef.current) m.remove();
    markersRef.current = [];

    for (const p of pinsRef.current) {
      const el = document.createElement('div');
      el.className = 'festie-map-marker';
      // a11y: each marker is a div MapLibre positions over the canvas. Expose it
      // as a focusable button announcing the meeting point.
      el.setAttribute('aria-label', p.label + (p.sublabel ? ' - ' + p.sublabel : ''));
      asMarkerButton(el, selectRef.current && (() => selectRef.current?.(p)));
      const marker = new gl.Marker({ element: el }).setLngLat([p.longitude, p.latitude]).addTo(map);
      markersRef.current.push(marker);
    }
  }, [status, pinsKey, mapRef, glRef, markersRef]);
}
