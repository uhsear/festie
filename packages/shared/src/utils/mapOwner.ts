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

/** The open mark with its name, at any text size: a mark grows by a fifth at most. */
const OPEN_MARK = 64;

/**
 * Room for the locate button between the header and the dock. `free` is what is left from the header down to the foot of
 * the button. An open mark stands in the middle of the free part, so then the button also needs to end below it.
 */
export const locateFits = (free: number, button: number, open: boolean): boolean => free >= (open ? 2 * button + OPEN_MARK : button);
