// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { amenitiesVisibleAt, amenityGlyph, humanizeAmenityType, type MapPin as Pin } from '@festie/shared/utils';
import type { GlMarker, GlRefObject, MapRefObject, MapStatus } from './mapDom';

/**
 * Amenity markers (festival-mapped; category glyph + color). Keyed off the
 * VISIBLE set so toggling a filter chip re-runs this effect (hide/show); the pin
 * array is read through a ref so the deps stay honest (`[status, amenitiesKey]`).
 * A tap or Enter/Space calls `onSelectPlace`; without it (authoring) the marker
 * adds no listener, so a tap still reaches the map click. Below AMENITY_MIN_ZOOM
 * the markers get `festie-amenity-hidden` (a class toggle, so DOM order and
 * listeners survive); stage and meeting-point markers are never gated, and
 * neither are amenities while authoring (no `onSelectPlace`), so an organiser
 * always sees the amenity they drop or move.
 */
export function useAmenityMarkers(
  mapRef: MapRefObject,
  glRef: GlRefObject,
  status: MapStatus,
  visibleAmenityPins: Pin[],
  amenitiesKey: string,
  markersRef: MutableRefObject<GlMarker[]>,
  onSelectPlace?: (pin: Pin) => void,
): boolean {
  // True while the zoom gate hides the markers, so the map can say why.
  const [zoomHidden, setZoomHidden] = useState(false);
  const pinsRef = useRef(visibleAmenityPins);
  pinsRef.current = visibleAmenityPins;
  const selectRef = useRef(onSelectPlace);
  selectRef.current = onSelectPlace;

  useEffect(() => {
    const map = mapRef.current;
    const gl = glRef.current;
    if (status !== 'ready' || !map || !gl) return;

    for (const m of markersRef.current) m.remove();
    markersRef.current = [];
    const els: HTMLElement[] = [];

    for (const p of pinsRef.current) {
      const { glyph, color } = amenityGlyph(p.amenityType);
      const el = document.createElement('div');
      el.className = 'festie-amenity-marker';
      el.style.setProperty('--amenity-color', color);
      el.setAttribute('aria-label', `${p.amenityType ? humanizeAmenityType(p.amenityType) : 'Amenity'}: ${p.label}`);
      el.setAttribute('role', 'button');
      el.setAttribute('tabindex', '0');
      el.textContent = glyph;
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
      els.push(el);
      markersRef.current.push(marker);
    }

    const gated = !!selectRef.current;
    const applyZoomGate = () => {
      const hidden = gated && !amenitiesVisibleAt(map.getZoom());
      for (const el of els) el.classList.toggle('festie-amenity-hidden', hidden);
      setZoomHidden(hidden);
    };
    applyZoomGate();
    map.on('zoom', applyZoomGate);
    return () => {
      map.off('zoom', applyZoomGate);
    };
  }, [status, amenitiesKey, mapRef, glRef, markersRef]);
  return zoomHidden;
}
