// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useEffect, useRef, type MutableRefObject } from 'react';
import {
  AMENITY_ICON_STROKE,
  amenityDiscsToKeep,
  amenityGlyph,
  amenityIconPath,
  humanizeAmenityType,
  type MapPin as Pin,
} from '@festie/shared/utils';
import type { GlMarker, GlRefObject, MapRefObject, MapStatus } from './mapDom';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** The AmenityIcon drawing as a DOM node, because MapLibre takes a plain element. The ink comes from the marker's CSS colour. */
function amenityIconElement(type: Pin['amenityType']): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  const attrs = {
    width: '14',
    height: '14',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': String(AMENITY_ICON_STROKE),
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  };
  for (const [name, value] of Object.entries(attrs)) svg.setAttribute(name, value);
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', amenityIconPath(type));
  svg.append(path);
  return svg;
}

/**
 * Amenity markers (festival-mapped; category icon + color). The caller passes only the pins to
 * draw (shared `amenitiesToDraw`) and keys the effect on that set; the pin
 * array is read through a ref so the deps stay honest (`[status, amenitiesKey]`).
 * A tap or Enter/Space calls `onSelectPlace`; without it (authoring) the marker
 * adds no listener, so a tap still reaches the map click. Outside authoring, discs of one type that would
 * sit on each other at this zoom show as one (shared `amenityDiscsToKeep`); `selectedId` always shows.
 */
export function useAmenityMarkers(
  mapRef: MapRefObject,
  glRef: GlRefObject,
  status: MapStatus,
  drawnAmenityPins: Pin[],
  amenitiesKey: string,
  markersRef: MutableRefObject<GlMarker[]>,
  onSelectPlace?: (pin: Pin) => void,
  selectedId: string | null = null,
): void {
  const pinsRef = useRef(drawnAmenityPins);
  pinsRef.current = drawnAmenityPins;
  const selectRef = useRef(onSelectPlace);
  selectRef.current = onSelectPlace;
  const discsRef = useRef<{ pin: Pin; el: HTMLElement }[]>([]);
  const authoring = !onSelectPlace;

  useEffect(() => {
    const map = mapRef.current;
    const gl = glRef.current;
    if (status !== 'ready' || !map || !gl) return;

    for (const m of markersRef.current) m.remove();
    markersRef.current = [];
    discsRef.current = [];

    for (const p of pinsRef.current) {
      const el = document.createElement('div');
      el.className = 'festie-amenity-marker';
      el.style.setProperty('--amenity-color', amenityGlyph(p.amenityType).color);
      el.setAttribute('aria-label', `${p.amenityType ? humanizeAmenityType(p.amenityType) : 'Amenity'}: ${p.label}`);
      el.setAttribute('role', 'button');
      el.setAttribute('tabindex', '0');
      el.append(amenityIconElement(p.amenityType));
      const marker = new gl.Marker({ element: el }).setLngLat([p.longitude, p.latitude]).addTo(map);
      if (selectRef.current) {
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          selectRef.current?.(p);
        });
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            selectRef.current?.(p);
          }
        });
      }
      markersRef.current.push(marker);
      discsRef.current.push({ pin: p, el });
    }
  }, [status, amenitiesKey, mapRef, glRef, markersRef]);

  // After the effect above, so it reads the discs just drawn. The map editor keeps every pin reachable.
  useEffect(() => {
    const map = mapRef.current;
    if (status !== 'ready' || !map || authoring) return;
    const at = (p: Pin) => map.project([p.longitude, p.latitude]);
    const thin = () => {
      const discs = discsRef.current;
      const keep = amenityDiscsToKeep(discs.map((d) => d.pin), selectedId, (a, b) => at(a).dist(at(b)));
      discs.forEach(({ el }, i) => {
        // Hiding the focused disc would drop keyboard focus to the page body.
        if (!keep[i] && el === document.activeElement) map.getContainer().focus({ preventScroll: true });
        el.style.display = keep[i] ? '' : 'none';
      });
    };
    thin();
    map.on('zoomend', thin);
    return () => {
      map.off('zoomend', thin);
    };
  }, [status, amenitiesKey, selectedId, authoring, mapRef]);
}
