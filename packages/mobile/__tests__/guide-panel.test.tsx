// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuideFacts } from '@festie/shared/utils/guideWords';
import GuidePanel, { nameInSentence, panelText, type GuideNudge, type GuidePanelProps, type GuidePanelView } from '../components/guide/GuidePanel';

const screen = vi.hoisted(() => ({ width: 390, height: 844, large: false, reduce: false }));
type Box = { children?: ReactNode; accessibilityLabel?: string; accessibilityLiveRegion?: string; numberOfLines?: number };
vi.mock('react-native', () => ({
  AccessibilityInfo: { setAccessibilityFocus: vi.fn() },
  Text: ({ children, numberOfLines }: Box) => <span data-lines={numberOfLines}>{children}</span>,
  View: ({ children, accessibilityLiveRegion }: Box) => <div aria-live={accessibilityLiveRegion as 'polite'}>{children}</div>,
  findNodeHandle: () => null,
  useWindowDimensions: () => ({ width: screen.width, height: screen.height, fontScale: 1 }),
}));
vi.mock('react-native-reanimated', () => ({
  default: { View: ({ children }: Box) => <div>{children}</div> },
  Easing: { bezier: () => undefined },
  useAnimatedStyle: () => ({}),
  useSharedValue: (value: number) => ({ get: () => value, set: () => {} }),
  withTiming: (value: number) => value,
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => screen.reduce }));
vi.mock('../hooks/useAnnounce', () => ({ useAnnounceIos: () => {} }));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1.4,
  bigNumberType: () => ({}),
  makeStyles: () => () => new Proxy({}, { get: () => ({}) }),
  typeStyle: () => ({}),
  useLargeText: () => screen.large,
  useTokens: () => ({ colors: { accent: {}, text: {} }, iconSize: {}, spacing: { 4: 16 } }),
}));
vi.mock('../components/PressableScale', () => ({ default: ({ children, accessibilityLabel }: Box) => <section aria-label={accessibilityLabel}>{children}</section> }));
vi.mock('../components/IconButton', () => ({ default: () => null }));
vi.mock('../components/FestieIcon', () => ({ default: () => null }));
vi.mock('../components/Sign', () => ({ default: ({ name }: { name: string }) => <i>{name}</i> }));
vi.mock('../components/Button', () => ({
  default: ({ label, variant, loading, disabled, accessibilityHint }: { label: string; variant: string; loading?: boolean; disabled?: boolean; accessibilityHint?: string }) => (
    <button className={variant} disabled={disabled} aria-busy={loading} title={accessibilityHint}>{label}</button>
  ),
}));
vi.mock('../components/DisplayWords', () => ({ default: ({ text }: { text: string }) => text }));
vi.mock('../components/SosControl', () => ({ default: ({ crewId }: { crewId: string | null }) => <b>{`SOS ${crewId}`}</b>, SOS_CLEARANCE: 72, SOS_CONTROL_SIZE: 64 }));

const CACTUS: GuideFacts = { kind: 'meeting-point', name: 'The big cactus', trust: 'sure', turn: 'ahead', cardinal: 'North', distanceM: 320, errorM: 8, trouble: null, fixAgeMs: 500, units: 'imperial' };
const MAYA: Partial<GuideFacts> = { kind: 'peer', name: 'Maya', targetAgeMs: 4000, targetDriftMs: 4000, targetAccuracyM: 8 };
const THEO: Partial<GuideFacts> = { kind: 'sos', name: 'Theo', targetAgeMs: 95_000, targetAccuracyM: 8 };
const go = (facts: Partial<GuideFacts> = {}): GuidePanelView => ({ state: 'go', facts: { ...CACTUS, ...facts } });
const near = (facts: Partial<GuideFacts> = {}): GuidePanelView => ({ state: 'near', facts: { ...CACTUS, distanceM: 20, errorM: 30, ...facts } });
const here = (facts: Partial<GuideFacts> = {}, setLine?: string): GuidePanelView => ({ state: 'here', facts: { ...CACTUS, ...facts }, setLine });
const gone = (kind: GuideFacts['kind'], name: string, onlyPosition = false): GuidePanelView => ({ state: 'gone', kind, name, onlyPosition });

const ALL = { northUp: false, tight: false, canNudge: true };
const buttons = (view: GuidePanelView, options = ALL) => panelText(view, options).buttons.map((b) => `${b.label}:${b.look}`);
const notes = (view: GuidePanelView, options = ALL) => panelText(view, options).notes.map((n) => n.text);

const IDLE: GuideNudge = { status: 'idle', message: null };
const draw = (view: GuidePanelView, props: Partial<GuidePanelProps> = {}): string =>
  renderToStaticMarkup(<GuidePanel placeKey="mp:cactus" view={view} crewId="c1" nudge={IDLE} onAction={() => {}} onSay={() => {}} {...props} />);
const words = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

beforeEach(() => Object.assign(screen, { width: 390, height: 844, large: false, reduce: false }));

describe('the words of each state', () => {
  it.each<[string, GuidePanelView, string, string[]]>([
    ['sure, on course', go(), 'Straight ahead', ['5 min walk, straight line']],
    ['sure, off course', go({ turn: 'left', timing: 'There by about 9:42' }), 'Turn left', ['There by about 9:42']],
    ['wide GPS', go({ kind: 'amenity', trust: 'rough', errorM: 22, trouble: 'gps-wide' }), 'Roughly ahead', ['5 min walk, straight line', 'GPS is off by about 70 ft here']],
    ['old own position', go({ trust: 'rough', trouble: 'old-fix', fixAgeMs: 30_000 }), 'Roughly ahead', ['No GPS for 30 s. This is from your last spot']],
    ['dead own position', go({ trust: 'none', trouble: 'old-fix', fixAgeMs: 95_000 }), 'North of you', ['No GPS for 1 min. This is from your last spot']],
    ['old friend', go({ ...MAYA, trust: 'rough', targetAgeMs: 70_000, targetDriftMs: 70_000, trouble: 'moved' }), 'Roughly ahead', ['Was here 1 min ago', 'Maya may have moved since then']],
    ['weak compass', go({ trust: 'rough', turn: 'bear-left', trouble: 'compass-unsure' }), 'Bear left', ['5 min walk, straight line', 'Direction unsure. Keep walking, it gets better']],
    ['figure 8', go({ trust: 'none', cardinal: 'North-east', trouble: 'calibrate' }), 'North-east of you', ['5 min walk, straight line', 'Direction unsure. Move the phone in a figure 8']],
    ['an area', go({ kind: 'zone' }), 'Straight ahead', ['5 min walk, straight line to the edge']],
    ['an SOS', go(THEO), 'Straight ahead', ['Sent the SOS from here 1 min ago']],
    ['close to a friend', near(MAYA), 'You’re close', ['Was here 4 s ago']],
    ['close to a place', near(), 'You’re close', []],
    ['here, with a set', here({ kind: 'stage', name: 'Mesa' }, 'Kestrel starts 9:45'), 'You’re here', ['Kestrel starts 9:45']],
  ])('%s', (_name, view, title, lines) => {
    expect(panelText(view, ALL).title).toBe(title);
    expect(notes(view)).toEqual(lines);
  });

  it('marks trouble, and only trouble, with the triangle', () => {
    const icons = (view: GuidePanelView) => panelText(view, ALL).notes.map((n) => n.icon);
    expect(icons(go({ trust: 'rough', trouble: 'gps-wide' }))).toEqual(['footprints', 'triangle-alert']);
    expect(icons(go(MAYA))).toEqual(['clock']);
    expect(icons(go({ timing: 'About 4 min late', timingWarn: true }))).toEqual(['triangle-alert']);
  });

  it('warns about a no-go area in one line of each way, in the text and for the screen reader', () => {
    for (const view of [go({ ...THEO, noGo: true }), near({ ...MAYA, noGo: true }), here({ noGo: true }), here({ ...THEO, noGo: true })]) {
      expect(notes(view).filter((line) => line === 'Inside a no-go area')).toHaveLength(1);
      expect(panelText(view, ALL).spoken.match(/Inside a no-go area\./g)).toHaveLength(1);
    }
    expect(notes(go({ ...THEO, noGo: true }))).toEqual(['Sent the SOS from here 1 min ago', 'Inside a no-go area']);
  });

  it('drops only the plain walking time when large text needs the room', () => {
    const tight = { ...ALL, tight: true };
    expect(notes(go({ trust: 'rough', trouble: 'compass-unsure' }), tight)).toEqual(['Direction unsure. Keep walking, it gets better']);
    expect(notes(go(), tight)).toEqual(['5 min walk, straight line']);
    expect(notes(go({ trust: 'rough', trouble: 'walk-only', timing: 'There by about 9:42' }), tight)).toHaveLength(2);
    expect(notes(go({ ...MAYA, trust: 'none', trouble: 'no-compass' }), tight)).toHaveLength(2);
  });

  it('says a compass word on a map that does not turn, on the screen and to the screen reader', () => {
    const { title, spoken, go: shown } = panelText(go({ turn: 'left' }), { ...ALL, northUp: true });
    expect(title).toBe('North of you');
    expect(shown?.about).toBe(false);
    expect(spoken).toMatch(/^North of you\. 1,050 feet to The big cactus/);
    expect(spoken).not.toContain('left');
  });
});

describe('the buttons of each state', () => {
  it.each<[string, GuidePanelView, string[]]>([
    ['on the way', go(), ['Change place:second', 'End:quiet']],
    ['close', near(), ['Change place:second', 'End:quiet']],
    ['finding you', { state: 'finding', kind: 'peer', name: 'Maya' }, ['Change place:second', 'End:quiet']],
    ['no GPS', { state: 'no-fix' }, ['Try again:main', 'End:quiet']],
    ['precise off', { state: 'precise-off' }, ['Open Settings:main', 'End:quiet']],
    ['no permission', { state: 'no-permission', kind: 'stage', name: 'Mesa' }, ['Open Settings:main', 'End:quiet']],
    ['location off', { state: 'location-off', kind: 'stage', name: 'Mesa' }, ['Turn on location:main', 'End:quiet']],
    ['far away', { state: 'far', distanceM: 96_560, units: 'imperial' }, ['Get directions:main', 'End:quiet']],
    ['no spot', { state: 'no-spot', name: 'Camp' }, ['Change place:main', 'End:quiet']],
    ['friend gone', gone('peer', 'Maya'), ['Looking for you:main', 'Change place:second', 'End:quiet']],
    ['SOS gone', gone('sos', 'Theo'), ['Change place:main', 'End:quiet']],
    ['place gone', gone('amenity', 'Water'), ['Change place:main', 'End:quiet']],
    ['here', here(), ['Done:main', 'Change place:second']],
    ['here, a friend', here(MAYA), ['Looking for you:main', 'Done:quiet']],
    ['here, an SOS', here(THEO), ['Call 911:danger', 'Done:quiet']],
  ])('%s', (_name, view, expected) => {
    expect(buttons(view)).toEqual(expected);
  });

  it('offers no push that nobody can get', () => {
    const none = { ...ALL, canNudge: false };
    expect(buttons(gone('peer', 'Maya'), none)).toEqual(['Change place:main', 'End:quiet']);
    expect(buttons(here(MAYA), none)).toEqual(['Done:main', 'Change place:second']);
  });
});

describe('names', () => {
  it('cuts a long name inside a sentence and keeps the end of the sentence', () => {
    expect(nameInSentence('Maya')).toBe('Maya');
    expect(Array.from(nameInSentence('🌵'.repeat(60)))).toHaveLength(40);
    expect(nameInSentence('Kaleidoscope Amphitheatre', 13)).toBe('Kaleidoscope…');
  });
  it('keeps an Arabic name from turning the sentence around', () => {
    expect(nameInSentence('يوسف')).toBe('\u200e\u2068يوسف\u2069');
  });
  it('gives the screen reader the whole name', () => {
    const name = 'Maximiliana-Alexandrina von Hohenberg-Sonnenschein';
    const html = draw(gone('peer', name));
    expect(html).toContain(`aria-label="${name} stopped sharing.`);
    expect(words(html)).toContain('… stopped sharing');
  });
});

describe('the panel', () => {
  const EVERY: GuidePanelView[] = [
    go(), go(MAYA), go(THEO), near(), here(), here(MAYA), here(THEO), { state: 'finding', kind: 'stage', name: 'Mesa' }, { state: 'no-fix' }, { state: 'precise-off' },
    { state: 'no-permission', kind: 'stage', name: 'Mesa' }, { state: 'location-off', kind: 'stage', name: 'Mesa' }, { state: 'far', distanceM: 9e4, units: 'metric' },
    { state: 'no-spot', name: 'Camp' }, gone('peer', 'Maya'), gone('sos', 'Theo'), gone('stage', 'Mesa'),
  ];
  it('has SOS, for the right crew, in every state', () => {
    for (const view of EVERY) expect(words(draw(view)), view.state).toContain('SOS c1');
  });
  it('is one stop for the screen reader, with all of it in one line', () => {
    const html = draw(go());
    expect(html.match(/<section/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Straight ahead, north. 1,050 feet to The big cactus. 5 min walk, straight line."');
  });
  it('shows "about" only for a rough distance', () => {
    expect(words(draw(go()))).toMatch(/Straight ahead 1,050 ft The big cactus/);
    expect(words(draw(go({ trust: 'rough', trouble: 'gps-wide' })))).toMatch(/about 1,050 ft/);
  });
  it('shows the map button only when there is a second face, and only with an arrow', () => {
    expect(words(draw(go()))).not.toMatch(/Map|Arrow/);
    expect(words(draw(go(), { face: 'arrow' }))).toContain('Map');
    expect(words(draw(go(), { face: 'map' }))).toContain('Arrow');
    expect(words(draw({ state: 'no-fix' }, { face: 'arrow' }))).not.toContain('Map');
  });
  it('uses the compass word on the map face only with Reduce Motion', () => {
    expect(words(draw(go(), { face: 'map' }))).toContain('Straight ahead');
    screen.reduce = true;
    expect(words(draw(go(), { face: 'map' }))).toContain('North of you');
    expect(words(draw(go(), { face: 'arrow' }))).toContain('Straight ahead');
  });
  it('gives the name one line, and drops the walking time, with large text and trouble on a short screen', () => {
    const rough = go({ trust: 'rough', trouble: 'compass-unsure' });
    expect(draw(rough)).toContain('data-lines="2"');
    Object.assign(screen, { width: 320, height: 568, large: true });
    expect(draw(rough)).not.toContain('data-lines="2"');
    expect(words(draw(rough))).not.toContain('min walk');
    expect(draw(go())).toContain('data-lines="2"');
  });
  it('offers "Face it and tap" only when asked to', () => {
    const weak = go({ kind: 'stage', name: 'Hollow', trust: 'rough', trouble: 'compass-unsure' });
    expect(words(draw(weak))).not.toContain('Face it');
    expect(words(draw(weak, { canFaceIt: true }))).toContain('See Hollow? Face it and tap');
  });
  it('shows what became of the push, once', () => {
    const view = gone('peer', 'Maya');
    expect(draw(view)).not.toContain('aria-live');
    expect(draw(view, { nudge: { status: 'sending', message: null } })).toContain('aria-busy="true"');
    const sent = draw(view, { nudge: { status: 'sent', message: 'Sent.' } });
    expect(sent).toMatch(/aria-live="polite">.*check.*Sent\./);
    expect(sent).toMatch(/<button[^>]*disabled=""[^>]*>Looking for you/);
    const failed = draw(view, { nudge: { status: 'error', message: 'No signal.' } });
    expect(failed).toMatch(/triangle-alert.*No signal\./);
    expect(failed).not.toContain('disabled=""');
    expect(draw(go(MAYA), { nudge: { status: 'sent', message: 'Sent.' } })).not.toContain('Sent.');
  });
});

it('reads no sensor, store or router in any file of the panel', () => {
  for (const file of ['GuidePanel', 'WhereToSheet', 'GuideRowArrow']) {
    const source = readFileSync(join(__dirname, `../components/guide/${file}.tsx`), 'utf8');
    expect(source.match(/from '[^']*(stores|expo-location|expo-sensors|expo-router|DeviceMotion|services)[^']*'/g), file).toBeNull();
  }
});
