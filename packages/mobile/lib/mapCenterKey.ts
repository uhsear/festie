import { haversineDistance, type Coord, type FestivalCamera } from '@festie/shared/utils';
import type { Festival } from '@festie/shared/types';

/**
 * What may move the map document's opening centre. A new centre reloads the whole WebView and loses
 * the view, so a pin that only shifts the pins' box is left out: pins reach the page by injection.
 */
export function mapCenterKey(
  festival: Pick<Festival, 'id' | 'latitude' | 'longitude'> | null | undefined,
  center: Coord | null,
): string {
  return `${festival?.id}|${festival?.latitude}|${festival?.longitude}|${center != null}`;
}

/** About half a phone screen at the zoom the document opens with. */
const OFF_SCREEN_M = 500;

/**
 * Where to fly when the only stage sits outside the opening view, else null. One stage gives no
 * bounds to fit, so an organizer who types its coordinates would otherwise see nothing happen.
 */
export function loneStageOffScreen(camera: FestivalCamera, docCenter: Coord | null, hasStages: boolean): Coord | null {
  if (!hasStages || camera.bounds || !camera.center || !docCenter) return null;
  return haversineDistance(docCenter, camera.center) > OFF_SCREEN_M ? camera.center : null;
}
