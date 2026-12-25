// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import type { ReactNode } from 'react';
import type { CrewMeetingPoint, Festival, PeerLocation, SosEntry, Stage } from '@festie/shared/types';
import type { MapPlace } from '@festie/shared/utils';
import type { DockAction, MapDockModel } from '@festie/shared/utils/mapDock';
import DockedMap from './DockedMap';
import PlainMap from './PlainMap';
import type { GuideFacts } from './useMapGuide';

export type MapFestivalWithStages = Festival & { stages?: Stage[] };

/** "Guide me" is on. The names are those of the guide's own props, so the caller can spread this. */
export interface MapGuide extends GuideFacts {
  crewId: string | null;
  map: import('maplibre-gl').Map | null;
  /** What the header and the dock cover, in px. */
  mapPadding: { top: number; bottom: number; left: number; right: number };
  onLocate: () => void;
  onChangePlace: () => void;
  onEnd: () => void;
}

/** What the map gives its dock. `<MapDock {...dock} />` or, while `guide` is set, the guide in its place. */
export interface MapDockSlot {
  model: MapDockModel;
  /** Empty without a crew. */
  crewId: string;
  /** Px at the top of the map that the header covers. */
  top: number;
  onAct: (act: DockAction) => void;
  /** A card that a mark opened has closed: gives the focus back to that mark. */
  onFocusMark: (id: string) => void;
  /** Px from the bottom of the map to the top of the dock. Tell it before paint, and tell where the dock is going to. */
  onHeight: (px: number) => void;
}

export interface FestivalMapProps {
  /** The full map page. Without it the map has no dock and never asks for a position by itself. */
  renderDock?: (dock: MapDockSlot, guide: MapGuide | null) => ReactNode;
  /** Over the top of the full map page. */
  header?: (model: MapDockModel, onAct: MapDockSlot['onAct']) => ReactNode;
  /** Full map page: null without a crew, undefined while the crew is not known yet. */
  crewId?: string | null;
  /** Null when the festival on screen is not the one of the crew. */
  festival?: MapFestivalWithStages | null;
  meetingPoints: CrewMeetingPoint[];
  /** Live positions. Whoever is not in it is not on the map. */
  peers?: PeerLocation[];
  /** All open SOS of the crew, newest first. */
  activeSosList?: SosEntry[];
  /** The raiser from an SOS banner. */
  focusSosUserId?: string;
  /** Changes on each arrival from an SOS banner, so a second tap for the same raiser aims the map again. */
  sosArrival?: number;
  /** A stage id to open on arrival (from "Show stage on map"). */
  focusPinId?: string | null;
  /** Called once the focus was applied, so the caller can clear its search param. */
  onFocusHandled?: () => void;
  /** Starts a meeting point at a place. Omit it for guests and after the festival. */
  onSetMeetingPoint?: (place: MapPlace) => void;

  // The map without a dock.
  /** A person places something: a mark takes no tap. */
  authoring?: boolean;
  /** Takes each tap on the map. */
  onMapClick?: (coord: { latitude: number; longitude: number }) => void;
  /** The points of an area or a plan that is being drawn. */
  draftPoints?: { latitude: number; longitude: number }[];
  /** Height classes of the map. */
  canvasClassName?: string;
  /** A list with the same points stands beside the map. */
  hasList?: boolean;
}

/**
 * The festival map. With `renderDock` it is the map page: marks, friends, SOS and one dock that answers the questions.
 * Without it, it is the organizer's editor and the small map of the crew page.
 *
 * It takes the props of today's CrewMap, so CrewMap.tsx can become `export { default } from './crew-map/FestivalMap'`.
 */
export default function FestivalMap(props: FestivalMapProps) {
  return props.renderDock ? <DockedMap {...props} renderDock={props.renderDock} /> : <PlainMap {...props} />;
}
