// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * mapOwner.ts — what the owners of the festival map, phone and web, need beside `buildMapDock`. Import it by its own
 * path, from map code only.
 */

import type { MapDockModel } from './mapDock';

/** Where the map opens, or null when nothing says where. Without a festival address it is where the crew is. */
export function mapHome({ home, marks }: Pick<MapDockModel, 'home' | 'marks'>): MapDockModel['home'] | null {
  if (home.bounds || home.center) return home;
  const [someone] = [...marks.sos, ...marks.friends];
  return someone ? { bounds: null, center: { latitude: someone.latitude, longitude: someone.longitude } } : null;
}
