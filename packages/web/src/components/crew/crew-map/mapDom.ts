// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import type { MutableRefObject } from 'react';

/** The parts of maplibre-gl that the map uses. */
export type MapLibre = Pick<typeof import('maplibre-gl'), 'Map' | 'Marker' | 'AttributionControl'>;

type GlMap = import('maplibre-gl').Map;
export type GlMarker = import('maplibre-gl').Marker;
export type MapRefObject = MutableRefObject<GlMap | null>;
export type GlRefObject = MutableRefObject<MapLibre | null>;
/** `no-graphics`: this browser cannot draw a map at all, so another try does not help. */
export type MapStatus = 'pending' | 'ready' | 'error' | 'no-graphics';
