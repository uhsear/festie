// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useEffect, useRef, type MutableRefObject } from 'react';
import {
  AMENITY_ICON_STROKE,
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
 * adds no listener, so a tap still reaches the map click.
 */
export function useAmenityMarkers(
  mapRef: MapRefObject,
  glRef: GlRefObject,
  status: MapStatus,
  drawnAmenityPins: Pin[],
  amenitiesKey: string,
  markersRef: MutableRefObject<GlMarker[]>,
  onSelectPlace?: (pin: Pin) => void,
): void {
  const pinsRef = useRef(drawnAmenityPins);
  pinsRef.current = drawnAmenityPins;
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
    }
  }, [status, amenitiesKey, mapRef, glRef, markersRef]);
}
