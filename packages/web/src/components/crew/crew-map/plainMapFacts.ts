// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/** What PlainMap says and draws beside the shared model: no state and no DOM. */

import { FIND_FRIEND_COPY } from '@festie/shared/constants';
import type { AmenityType, Festival, PeerLocation } from '@festie/shared/types';
import {
  amenitiesToDraw,
  extractAmenityPins,
  extractSiteplan,
  extractStagePins,
  extractZones,
  formatBatteryLabel,
  formatDistance,
  formatShareWindow,
  formatStaleness,
  groupStagePins,
  headingToArrow,
  humanizeAmenityType,
  isNoGo,
  isPeerStale,
  MAP_COPY,
  nearStageName,
  siteplanImageSource,
  type MapPin,
} from '@festie/shared/utils';
import type { MapDockModel, MapMarks } from '@festie/shared/utils/mapDock';
import { homeBounds } from '@festie/shared/utils/mapFind';
import { mapHome } from '@festie/shared/utils/mapOwner';

const spot = ({ id, label, latitude, longitude }: MapPin) => ({ id, label, latitude, longitude });

/** The editor draws every pin that can be moved: also stages that still share one spot. */
export function editorMarks(festival: Festival | null): MapMarks {
  const config = festival?.mapConfig;
  return {
    stages: extractStagePins(festival).map((p) => ({ ...spot(p), color: p.color ?? null })),
    places: extractAmenityPins(config).map((p) => {
      const typeName = humanizeAmenityType(p.amenityType!);
      return { ...spot(p), type: p.amenityType!, label: p.label || typeName, typeName };
    }),
    zones: extractZones(config).map((z) => ({ id: z.id, label: z.label, color: z.color, rings: z.rings, noGo: isNoGo(z) })),
    plan: siteplanImageSource(extractSiteplan(config)),
    friends: [], meets: [], sos: [], self: null, chosen: null, selected: null, venue: null,
  };
}

interface CrewView {
  meetPins: readonly MapPin[];
  chosen: AmenityType | null;
  /** The place of the open card. */
  openPlace: string | null;
  /** A member places a point, so every place shows. */
  all: boolean;
}

/** The crew's marks: first aid and one kind of place, and one mark for stages that share a spot. Its card names them. */
export function crewMarks(model: MapDockModel, festival: Festival | null, { meetPins, chosen, openPlace, all }: CrewView): MapMarks {
  const { marks } = model;
  const { groups } = groupStagePins(extractStagePins(festival));
  const drawn = new Set(
    amenitiesToDraw(extractAmenityPins(festival?.mapConfig), { chosen, keepId: openPlace, all }).map((p) => p.id),
  );
  return {
    ...marks,
    stages: [...marks.stages, ...groups.map((g) => ({ ...spot(g), color: null }))],
    places: marks.places.filter((p) => drawn.has(p.id)),
    // After the festival the model drops the points, and the list beside this map keeps them.
    meets: marks.meets.length ? marks.meets : meetPins.map(spot),
  };
}

/** Where the map opens. Its crew, its areas or its plan say it when the festival has no address and no stage. */
export function openingView(model: MapDockModel, { meets, zones, plan }: MapMarks): MapDockModel['home'] | null {
  const known = mapHome(model);
  if (known) return known;
  const corners = [...zones.flatMap((z) => z.rings.flat()), ...(plan?.coordinates ?? [])];
  const points = [...meets, ...corners.map(([longitude, latitude]) => ({ latitude, longitude }))];
  return points[0] ? { bounds: homeBounds(null, points), center: points[0] } : null;
}

const joined = (parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' · ');

/** What the crew may know about a friend: "Live · just now · near Main Stage · Battery 8% — regroup". */
export function friendLine(peer: PeerLocation, festival: Festival | null, nowMs: number): string {
  const age = formatStaleness(peer.serverAt).replace(/^as of /, '');
  const near = nearStageName({ latitude: peer.lat, longitude: peer.lng }, groupStagePins(extractStagePins(festival)).placed);
  const old = isPeerStale(peer.serverAt, nowMs);
  const heading = headingToArrow(peer.heading);
  const battery = formatBatteryLabel(peer.battery);
  return joined([
    old ? `Last seen ${age}` : `Live · ${age}`,
    near && FIND_FRIEND_COPY.nearStage(near),
    ...(old ? [] : [
      heading && `Heading ${heading}`,
      battery && `Battery ${battery}`,
      peer.lowPower && 'Low power',
      formatShareWindow(peer.expiresAt, nowMs),
    ]),
    // At least 5 m, so rounding never claims "0 m".
    !!peer.accuracy && peer.accuracy > 0 && `±${formatDistance(Math.max(peer.accuracy, 5))}`,
  ]);
}

const count = (n: number, one: string, many = `${one}s`) => n > 0 && `${n} ${n === 1 ? one : many}`;

/** The line under the map: how much is on it. */
export function countLine(festival: Festival | null, meets: number, peers: readonly PeerLocation[], authoring: boolean, nowMs: number): string {
  const stages = extractStagePins(festival).length;
  const amenities = extractAmenityPins(festival?.mapConfig).length;
  const old = peers.filter((p) => isPeerStale(p.serverAt, nowMs)).length;
  const counts = joined([
    count(meets, 'mapped meeting point'),
    count(stages, 'stage'),
    count(amenities, 'amenity', 'amenities'),
    count(peers.length - old, 'live crew member'),
    count(old, 'last seen', 'last seen'),
  ]);
  if (authoring) return counts || MAP_COPY.authoringHint;
  if (stages || amenities) return counts;
  return counts ? `${counts} · no stages or amenities mapped yet` : 'No stages or amenities mapped yet';
}
