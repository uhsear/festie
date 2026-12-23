// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { MapPin } from '@festie/shared/utils';
import { useAmenityMarkers } from './useAmenityMarkers';
import type { GlMarker, GlRefObject, MapRefObject } from './mapDom';

const restroom = (id: string, longitude: number): MapPin => ({
  id,
  kind: 'amenity',
  label: id,
  amenityType: 'toilet',
  latitude: 0,
  longitude,
});

function setup(authoring = false) {
  const elements: HTMLElement[] = [];
  const container = document.createElement('div');
  container.tabIndex = 0;
  document.body.replaceChildren(container);
  class FakeMarker {
    constructor(opts: { element: HTMLElement }) {
      elements.push(opts.element);
      container.append(opts.element);
    }
    setLngLat() {
      return this;
    }
    addTo() {
      return this;
    }
    remove() {}
  }
  const view = { pxPerDegree: 10 };
  const zoomend = new Set<() => void>();
  const map = {
    project: ([lng]: [number, number]) => {
      const x = lng * view.pxPerDegree;
      return { x, dist: (o: { x: number }) => Math.abs(o.x - x) };
    },
    on: (_type: 'zoomend', fn: () => void) => zoomend.add(fn),
    off: (_type: 'zoomend', fn: () => void) => zoomend.delete(fn),
    getContainer: () => container,
  };
  const mapRef = { current: map } as unknown as MapRefObject;
  const glRef = { current: { Marker: FakeMarker } } as unknown as GlRefObject;
  const markersRef = { current: [] as GlMarker[] };
  const pins = [restroom('a', 0), restroom('b', 1)];
  const onSelect = authoring ? undefined : vi.fn();
  const hook = renderHook(
    ({ selectedId }: { selectedId: string | null }) =>
      useAmenityMarkers(mapRef, glRef, 'ready', pins, 'ab', markersRef, onSelect, selectedId),
    { initialProps: { selectedId: null as string | null } },
  );
  return {
    ...hook,
    container,
    elements,
    zoomend,
    shown: () => elements.filter((el) => el.style.display !== 'none').map((el) => el.getAttribute('aria-label')),
    zoomTo: (pxPerDegree: number) => {
      view.pxPerDegree = pxPerDegree;
      zoomend.forEach((fn) => fn());
    },
  };
}

describe('useAmenityMarkers with discs that would sit on each other', () => {
  it('shows one of the pair, and both once the map is zoomed in', () => {
    const { shown, zoomTo, zoomend, unmount } = setup();
    expect(shown()).toEqual(['Restrooms: a']);
    zoomTo(100);
    expect(shown()).toEqual(['Restrooms: a', 'Restrooms: b']);
    zoomTo(10);
    expect(shown()).toEqual(['Restrooms: a']);
    unmount();
    expect(zoomend.size).toBe(0);
  });

  it('gives the spot to the selected place without rebuilding the markers', () => {
    const { shown, rerender, elements } = setup();
    rerender({ selectedId: 'b' });
    expect(shown()).toEqual(['Restrooms: b']);
    rerender({ selectedId: null });
    expect(shown()).toEqual(['Restrooms: a']);
    expect(elements).toHaveLength(2);
  });

  it('moves focus to the map when the focused place is cleared and its disc hides', () => {
    const { container, elements, rerender } = setup();
    rerender({ selectedId: 'b' });
    elements[1]!.focus();
    rerender({ selectedId: null });
    expect(container).toHaveFocus();
  });

  it('moves focus to the map when a zoom out hides the focused disc, and leaves a shown disc focused', () => {
    const { container, elements, zoomTo } = setup();
    zoomTo(100);
    elements[1]!.focus();
    zoomTo(10);
    expect(container).toHaveFocus();
    elements[0]!.focus();
    zoomTo(9);
    expect(elements[0]).toHaveFocus();
  });

  it('hides nothing while authoring', () => {
    expect(setup(true).shown()).toEqual(['Restrooms: a', 'Restrooms: b']);
  });
});
