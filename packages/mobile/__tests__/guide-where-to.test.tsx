// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { GuidePlace } from '@festie/shared/utils/guideTargets';
import WhereToSheet, { wayTo, whereToGroups, type GuideSelf, type WhereToSheetProps } from '../components/guide/WhereToSheet';

type Box = { children?: ReactNode; accessibilityLabel?: string; accessibilityRole?: string };
vi.mock('react-native', () => ({
  AccessibilityInfo: { setAccessibilityFocus: vi.fn() },
  ScrollView: ({ children }: Box) => <div>{children}</div>,
  // The title of the sheet draws DisplayWords. A plain string with the role is the title of a group.
  Text: ({ children, accessibilityRole }: Box) => (accessibilityRole === 'header' && typeof children === 'string' ? <h2>{children}</h2> : <span>{children}</span>),
  View: ({ children }: Box) => <div>{children}</div>,
  findNodeHandle: () => null,
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1.4,
  makeStyles: () => () => new Proxy({}, { get: () => ({}) }),
  typeStyle: () => ({}),
  useLargeText: () => false,
  useTokens: () => ({ colors: { accent: {}, bg: { card: '#1a1a1a' }, stage: { fallback: '#888888' }, text: {} }, iconSize: {}, spacing: {} }),
}));
vi.mock('../components/PressableScale', () => ({ default: ({ children, accessibilityLabel }: Box) => <button aria-label={accessibilityLabel}>{children}</button> }));
vi.mock('../components/Row', () => ({
  default: ({ lead, name, second, end, label }: Record<'lead' | 'name' | 'second' | 'end', ReactNode> & { label: string }) => <button aria-label={label}>{lead}{name}{second}{end}</button>,
}));
vi.mock('../components/StageName', () => ({ StageRail: ({ color }: { color: string }) => <u>{`rail ${color}`}</u> }));
vi.mock('../components/guide/GuidePictures', () => ({ GuideDisc: ({ mark }: { mark: GuidePlace }) => <u>{`disc ${mark.kind} ${mark.amenityType ?? ''}`}</u> }));
vi.mock('../components/Avatar', () => ({ default: ({ old }: { old: boolean }) => <u>{old ? 'old face' : 'face'}</u> }));
vi.mock('../components/DisplayWords', () => ({ default: ({ text }: { text: string }) => text }));
vi.mock('../components/EndFade', () => ({ default: () => null, useScrollMore: () => ({ more: false, less: false, scrollProps: {} }) }));
vi.mock('../components/SheetShell', () => ({ default: ({ visible, children }: Box & { visible: boolean }) => (visible ? children : null) }));

/** Metres east and north of the start. */
const at = (east: number, north: number) => ({ latitude: 28.5 + north / 111_195, longitude: -81.4 + east / (111_195 * Math.cos((28.5 * Math.PI) / 180)) });
const place = (key: string, kind: GuidePlace['kind'], name: string, east: number, north: number, more: Partial<GuidePlace> = {}): GuidePlace => ({ key, kind, name, coord: at(east, north), ...more });
const SELF: GuideSelf = { coord: at(0, 0), accuracyM: 8, ageMs: 500, headingDeg: 0, headingErrDeg: 8 };
const corner = (east: number, north: number): [number, number] => { const c = at(east, north); return [c.longitude, c.latitude]; };
const square = (r: number) => [[corner(-r, -r), corner(r, -r), corner(r, r), corner(-r, r)]];

const THEO = place('sos:theo', 'sos', 'Theo', -232, 140, { ageMs: 95_000, accuracyM: 8 });
const CACTUS = place('mp:cactus', 'meeting-point', 'The big cactus', 0, 320);
const MAYA = place('peer:maya', 'peer', 'Maya', 160, 210, { ageMs: 4000, driftMs: 4000, accuracyM: 8 });
const JONAS = place('peer:jonas', 'peer', 'Jonas', -60, 376, { ageMs: 70_000, driftMs: 70_000, accuracyM: 8 });
const WATER_FAR = place('amenity:1', 'amenity', 'Refill by the gate', 400, 0, { amenityType: 'water' });
const WATER = place('amenity:2', 'amenity', 'Refill behind Mesa', 60, 130, { amenityType: 'water' });
const GATE = place('amenity:3', 'gate', 'North gate', -60, -70, { amenityType: 'entrance' });
const MESA = place('stage:mesa', 'stage', 'Mesa', 300, 360, { set: { artist: 'Kestrel', startMs: 1, endMs: 2 } });
const HOLLOW = place('stage:hollow', 'stage', 'Hollow', 100, -60);
const VENDORS = place('zone:vendors', 'zone', 'Vendors', 0, 0, { rings: square(30) });
const PLACES = [THEO, CACTUS, MAYA, JONAS, WATER_FAR, WATER, GATE, MESA, HOLLOW, VENDORS];

const draw = (props: Partial<WhereToSheetProps> = {}): string =>
  renderToStaticMarkup(
    <WhereToSheet visible onClose={() => {}} onPick={() => {}} places={PLACES} currentKey="mp:cactus" lastKey="stage:mesa" self={SELF} units="imperial" setLineOf={(s) => `${s.artist} starts 9:45`} {...props} />,
  );
const labels = (html: string) => [...html.matchAll(/aria-label="([^"]*)"/g)].map((m) => m[1]!);
const headings = (html: string) => [...html.matchAll(/<h2>([^<]*)/g)].map((m) => m[1]!);

describe('the way to a place', () => {
  it('points the way the arrow would, in steps of 5 degrees', () => {
    expect(wayTo(place('a', 'stage', 'A', 100, 100), SELF).offDeg).toBe(45);
    expect(wayTo(place('a', 'stage', 'A', 100, 97), SELF).offDeg).toBe(45);
    expect(wayTo(place('a', 'stage', 'A', -200, 0), SELF).offDeg).toBe(-90);
  });
  it('takes the short way over north', () => {
    expect(wayTo(place('a', 'stage', 'A', 35, 198), { ...SELF, headingDeg: 350 }).offDeg).toBe(20);
    expect(wayTo(place('a', 'stage', 'A', -35, 198), { ...SELF, headingDeg: 10 }).offDeg).toBe(-20);
  });
  it('has a distance but no arrow while the direction is not sure', () => {
    for (const self of [{ ...SELF, headingErrDeg: 40 }, { ...SELF, headingDeg: null, headingErrDeg: null }, { ...SELF, ageMs: 30_000 }]) {
      expect(wayTo(HOLLOW, self).offDeg).toBeNull();
      expect(wayTo(HOLLOW, self).distanceM).toBeCloseTo(116.6, 0);
    }
    // Close by, 70 s of walking can put a friend on any side of you.
    expect(wayTo({ ...JONAS, coord: at(0, 120) }, SELF).offDeg).toBeNull();
    expect(wayTo({ ...JONAS, coord: at(0, 120), ageMs: 4000, driftMs: 4000 }, SELF).offDeg).toBe(0);
    expect(wayTo({ ...MAYA, accuracyM: 2000 }, SELF).offDeg).toBeNull();
  });
  it('knows when you stand in the area', () => {
    expect(wayTo(VENDORS, SELF).inside).toBe(true);
    expect(wayTo(VENDORS, { ...SELF, coord: at(0, 200) }).inside).toBe(false);
  });
});

describe('the groups', () => {
  const keys = (group: GuidePlace[]) => group.map((p) => p.key);
  it('leaves the place you go to now out, and keeps the last one', () => {
    const groups = whereToGroups(PLACES, { currentKey: 'mp:cactus', lastKey: 'stage:mesa', self: SELF });
    expect(keys(groups.sos)).toEqual(['sos:theo']);
    expect(keys(groups.last)).toEqual(['stage:mesa']);
    expect(keys(groups.crew)).toEqual(['peer:maya', 'peer:jonas']);
    expect(keys(groups.stages)).toEqual(['stage:mesa', 'stage:hollow']);
    expect(Object.values(groups).flat().some((p) => p.key === 'mp:cactus')).toBe(false);
  });
  it('shows the nearest one of each type', () => {
    expect(keys(whereToGroups(PLACES, { currentKey: null, lastKey: null, self: SELF }).nearest)).toEqual(['amenity:2', 'amenity:3']);
    expect(keys(whereToGroups(PLACES, { currentKey: null, lastKey: null, self: { ...SELF, coord: at(390, 0) } }).nearest)).toContain('amenity:1');
  });
  it('lists every place by its name without a position', () => {
    const groups = whereToGroups(PLACES, { currentKey: null, lastKey: null, self: null });
    expect(groups.nearest).toEqual([]);
    expect(keys(groups.places)).toEqual(['amenity:1', 'amenity:2', 'amenity:3']);
  });
  it('forgets a last place that is gone', () => {
    expect(whereToGroups(PLACES, { currentKey: null, lastKey: 'stage:old', self: SELF }).last).toEqual([]);
  });
});

describe('the sheet', () => {
  it('puts SOS first and the groups in their order', () => {
    const html = draw();
    expect(headings(html)).toEqual(['Go back to', 'Crew', 'Nearest', 'Stages', 'Areas']);
    expect(labels(html)[0]).toBe('Guide me to Theo, Sent an SOS 1 min ago, 890 feet, turn left');
  });
  it('says where each button leads, how far and which way', () => {
    const all = labels(draw());
    expect(all).toContain('Guide me to the nearest Water, 470 feet, bear right');
    expect(all).toContain('Guide me to Mesa, Kestrel starts 9:45, 1,550 feet, bear right');
    expect(all).toContain('Guide me to Jonas, was here 1 min ago, 1,250 feet, straight ahead');
    expect(all).toContain('Guide me to Vendors, To the nearest edge, You’re in it');
  });
  it('shows the filled disc of the map before a place, a face before a friend and the colour of a stage', () => {
    const html = draw({ currentKey: null, stageColors: { 'stage:hollow': '#6fd98a' } });
    const signOf = (label: string) => new RegExp(`aria-label="Guide me to ${label}[^"]*"><u>([^<]*)`).exec(html)?.[1]?.trim();
    expect(['Theo', 'The big cactus', 'the nearest Water', 'the nearest Entrance', 'Maya', 'Jonas', 'Hollow'].map(signOf)).toEqual([
      'disc sos', 'disc meeting-point', 'disc amenity water', 'disc gate entrance', 'face', 'old face', 'rail #6fd98a',
    ]);
  });
  it('works without a position, and with one that is too old to be true', () => {
    for (const self of [null, { ...SELF, ageMs: 95_000 }]) {
      const html = draw({ self });
      expect(headings(html)).toEqual(['Go back to', 'Crew', 'Places', 'Stages', 'Areas']);
      expect(html).not.toMatch(/\d ft/);
      expect(labels(html)).toContain('Guide me to Hollow');
    }
  });
  it('warns about a no-go area in the words of the guide, on the row and for the screen reader, wherever the place stands', () => {
    const places = [THEO, CACTUS, MAYA].map((p) => ({ ...p, noGo: true as const }));
    const button = (html: string, name: string) => new RegExp(`<button aria-label="Guide me to ${name}([^"]*)">(.*?)</button>`).exec(html)!.slice(1);
    for (const html of [draw({ places, currentKey: null, lastKey: null }), draw({ places, currentKey: null, lastKey: 'mp:cactus', self: null })]) {
      expect(html.match(/<button/g)!.length).toBe(html.match(/>Inside a no-go area</g)!.length);
      for (const { name } of places) expect(button(html, name)).toEqual([expect.stringContaining(', Inside a no-go area'), expect.stringContaining('Inside a no-go area')]);
    }
    expect(button(draw({ places, currentKey: null }), 'Theo')).toEqual([
      ', Sent an SOS 1 min ago, Inside a no-go area, 890 feet, turn left', expect.stringContaining('Sent an SOS 1 min ago'),
    ]);
    expect(draw()).not.toContain('no-go');
  });
  it('shows no arrow while the direction is not sure', () => {
    expect(draw()).toContain('<Svg');
    const rough = draw({ self: { ...SELF, headingErrDeg: 40 } });
    expect(rough).not.toContain('<Svg');
    expect(rough).toContain('470 ft');
  });
  it('says so when there is nowhere else to go', () => {
    expect(draw({ places: [CACTUS] })).toContain('No other place to guide you to yet.');
    expect(draw()).not.toContain('No other place');
  });
  it('draws nothing while it is closed', () => {
    expect(draw({ visible: false })).toBe('');
  });
});
