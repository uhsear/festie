// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/** One busy festival evening for tests and stories of the map dock. All names are invented. */

import type { AmenityType, CrewMeetingPoint, FestivalDay, FestivalMapConfig, PeerLocation, SosEntry, Stage } from '../types/domain';
import type { MapDockInput } from '../utils/mapDock';
import { makeFestivalSet } from './festivalSet';

/** Saturday, August 1, 9:53 PM at the festival. */
export const DOCK_NOW = Date.parse('2026-08-02T02:53:00Z');
const MIN = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

/** Metres north and east of the middle of the festival. */
const spot = (north: number, east: number) => ({
  latitude: 41.87 + north / 111_195,
  longitude: -87.62 + east / (111_195 * Math.cos((41.87 * Math.PI) / 180)),
});
const lngLat = (north: number, east: number): [number, number] => [spot(north, east).longitude, spot(north, east).latitude];

const stage = (id: string, name: string, north: number, east: number, color: string): Stage => ({
  id, name, color, festivalId: 'f1', ...spot(north, east), createdAt: '', updatedAt: '',
});
const STAGES = [
  stage('forest', 'Forest Stage', 200, 150, '#00e8d0'),
  stage('neon', 'The Neon Garden Pavilion', 60, -80, '#ffb300'),
  stage('main', 'Main Stage', -260, 30, '#ff3366'),
  stage('hill', 'Hilltop', 420, -120, '#8bd450'),
  stage('sub', 'Sub', 430, 120, '#7c5cff'),
];
const set = (id: string, stageId: string, artist: string, startTime: string, endTime: string) =>
  makeFestivalSet({ id, stageId, artist, startTime, endTime, dayIndex: 0 });
const SETS = [
  set('tide', 'forest', 'Low Tide', '21:00', '22:00'),
  set('pulse', 'forest', 'Neon Pulse', '22:15', '23:15'),
  set('ayla', 'neon', 'Ayla Moss', '21:30', '22:30'),
  set('kilo', 'main', 'Kilo Drift', '21:00', '22:30'),
  set('pine', 'hill', 'Pine Hollow', '21:15', '22:15'),
  set('volt', 'sub', 'Volt & Vesper', '22:30', '23:30'),
];

type Place = [id: string, type: AmenityType, label: string, north: number, east: number];
const PLACES: Place[] = [
  ['w1', 'water', 'Water', 120, 60],
  ['w2', 'water', 'Water', -240, 60],
  ['wc', 'toilet', 'Restrooms', 180, -60],
  ['aid', 'medical', 'Medical', -40, 90],
  ['x1', 'exit', 'North exit', 260, 0],
  ['in', 'entrance', 'Main gate', -400, 0],
  ['eat', 'food', 'Taco Casa', 90, -140],
  ['info', 'info', 'Info point', 20, 120],
];
const mapConfig = (places: Place[]): FestivalMapConfig => ({
  version: 1,
  amenities: {
    type: 'FeatureCollection',
    features: places.map(([id, amenityType, label, north, east]) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: lngLat(north, east) },
      properties: { id, amenityType, label },
    })),
  },
});

/** A friend who shares now. `ago` is the age of the last position. */
export const dockPeer = (id: string, username: string, north: number, east: number, ago = 5000): PeerLocation => ({
  crewId: 'c1',
  userId: id,
  username,
  lat: spot(north, east).latitude,
  lng: spot(north, east).longitude,
  capturedAt: iso(DOCK_NOW - ago),
  serverAt: iso(DOCK_NOW - ago),
  expiresAt: iso(DOCK_NOW + 90 * MIN),
});
export const dockSos = (id: string, username: string, placed = true): SosEntry => ({
  crewId: 'c1',
  userId: id,
  username,
  raisedAt: iso(DOCK_NOW - 70_000),
  ...(placed ? { position: { lat: spot(210, 140).latitude, lng: spot(210, 140).longitude, capturedAt: iso(DOCK_NOW - 70_000) } } : {}),
});
const meeting = (id: string, label: string, north: number, east: number, inMin: number | null) =>
  ({
    id, crew_id: 'c1', created_by: 'u1', label, location: '', type: 'custom', stage_reference: null,
    meet_at: inMin === null ? null : iso(DOCK_NOW + inMin * MIN),
    ...spot(north, east), active: true, created_at: iso(DOCK_NOW),
  }) as CrewMeetingPoint;

const DAYS = ['2026-08-01', '2026-08-02'].map(
  (date, dayIndex): FestivalDay => ({ id: date, festivalId: 'f1', date, dayIndex, createdAt: '', updatedAt: '' }),
);

/** What `buildMapDock` takes, for a crew member on foot at a busy festival. Change what the case needs. */
export const mapDockInput = (more: Partial<MapDockInput> = {}): MapDockInput => ({
  nowMs: DOCK_NOW,
  festival: {
    id: 'f1', name: 'Demo Fest 2026', startDate: '2026-08-01', endDate: '2026-08-02', location: 'Lake Park', timeZone: 'America/Chicago',
    mapConfig: mapConfig(PLACES),
  },
  days: DAYS,
  stages: STAGES,
  sets: SETS,
  picks: { pulse: 'must' },
  who: 'crew',
  selfUserId: 'me',
  peers: [
    dockPeer('maya', 'Maya Cruz', 205, 145),
    dockPeer('jo', 'Jo Park', 195, 155),
    dockPeer('ari', 'Ari Stone', 190, 150),
    dockPeer('lou', 'Lou Fox', 62, -78),
    dockPeer('finn', 'Finn Moss', 58, -84, 65_000),
  ],
  sos: [],
  meetingPoints: [meeting('oak', 'Big oak by the water', 260, 60, 67), meeting('totem', 'Totem', -80, -20, null)],
  share: null,
  fix: { ...spot(0, 0), accuracyM: 10, atMs: DOCK_NOW },
  location: 'on',
  asked: false,
  offline: false,
  mapSaved: true,
  save: null,
  view: { kind: 'rest' },
  screen: { width: 390, height: 844, textScale: 1, sosInDock: false },
  ...more,
});
