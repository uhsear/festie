// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useDraftMarkers } from './useDraftMarkers';
import type { GlMarker, GlRefObject, MapRefObject } from './mapDom';

describe('useDraftMarkers', () => {
  it('paints the dot from theme CSS variables so it reads on the Daylight basemap', () => {
    const elements: HTMLElement[] = [];
    class FakeMarker {
      constructor(opts: { element: HTMLElement }) {
        elements.push(opts.element);
      }
      setLngLat() {
        return this;
      }
      addTo() {
        return this;
      }
      remove() {}
    }
    const mapRef = { current: {} } as unknown as MapRefObject;
    const glRef = { current: { Marker: FakeMarker } } as unknown as GlRefObject;
    const markersRef = { current: [] as GlMarker[] };
    renderHook(() =>
      useDraftMarkers(mapRef, glRef, 'ready', [{ latitude: 1, longitude: 2 }], 'k', markersRef),
    );
    expect(elements).toHaveLength(1);
    const css = elements[0]!.style.cssText;
    expect(css).toContain('var(--color-accent-aqua)');
    expect(css).toContain('var(--color-text-primary)');
    expect(css).not.toMatch(/#fff|#00e8d0/i);
  });
});
