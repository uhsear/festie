// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { MapPin } from '@festie/shared/utils';
import type { PeerLocation } from '@festie/shared/types';
import { useMapFraming } from './useMapFraming';
import type { GlRefObject, MapRefObject } from './mapDom';

const stage = (id: string, latitude: number, longitude: number): MapPin => ({ id, kind: 'stage', label: id, latitude, longitude });
const VENUE = { latitude: 28.5383, longitude: -81.3792 };

/** Frames the map once and returns the points it was fitted to. */
function framed(stagePins: MapPin[], peers: { lat: number; lng: number }[] = []) {
  class LngLatBounds {
    points: [number, number][];
    constructor(first: [number, number]) {
      this.points = [first];
    }
    extend(p: [number, number]) {
      this.points.push(p);
      return this;
    }
  }
  const fitBounds = vi.fn();
  const mapRef = { current: { fitBounds } } as unknown as MapRefObject;
  const glRef = { current: { LngLatBounds } } as unknown as GlRefObject;
  const data = { pins: [], stagePins, amenityPins: [], zones: [], siteplan: null, peers: peers as PeerLocation[], sosList: [] };
  const keys = { pinsKey: '', stagesKey: '', allAmenitiesKey: '', zonesKey: '', siteplanKey: '', peersKey: '', sosIdsKey: '' };
  const cameraRef = { current: { center: VENUE, bounds: null, limitZoomOut: false } };
  renderHook(() => useMapFraming(mapRef, glRef, 'ready', data, keys, cameraRef, { current: false }));
  // The first point starts the box and is then added like the rest.
  return (fitBounds.mock.calls[0]?.[0] as LngLatBounds | undefined)?.points.slice(1);
}

describe('useMapFraming', () => {
  it('leaves a stage in Antarctica out of the first view', () => {
    const lake = stage('lake', 28.539, -81.38);
    const hill = stage('hill', 28.541, -81.377);
    expect(framed([lake, stage('wood', -81.378, 28.5375), hill])).toEqual([[-81.38, 28.539], [-81.377, 28.541]]);
    // One good stage is no box: the map stays centred on the site.
    expect(framed([lake, stage('wood', -81.378, 28.5375)])).toBeUndefined();
  });

  it('keeps a friend who is far away in view', () => {
    expect(framed([stage('lake', 28.539, -81.38)], [{ lat: 25.76, lng: -80.19 }])).toEqual([[-81.38, 28.539], [-80.19, 25.76]]);
  });
});
