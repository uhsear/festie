import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { DOCK_NOW, dockPeer, dockSos, mapDockInput } from '@festie/shared/test-fixtures/mapDockInput';
import { buildMapDock, type DockAction, type MapDockInput, type MapView } from '@festie/shared/utils/mapDock';
import MapDock from './MapDock';

const LONG = 'The Extraordinarily Long Midnight Garden Pavilion by the Old Harbour Wall';
const busy = mapDockInput();
const nothing = { ...busy.festival, mapConfig: undefined };

/** What the evening is like. */
const CASES = {
  busy: {},
  sharing: { share: { expiresAt: new Date(DOCK_NOW + 40 * 60_000).toISOString(), paused: false } },
  sos: { sos: [dockSos('maya', 'Maya Cruz')] },
  'sos twice': { sos: [dockSos('maya', 'Maya Cruz'), dockSos('jo', 'Jo Park', false)] },
  'no fix': { fix: null, location: 'idle' },
  denied: { fix: null, location: 'denied', asked: true },
  finding: { fix: null, location: 'locating', asked: true },
  far: { asked: true, fix: { latitude: 42.6, longitude: -87.62, accuracyM: 10, atMs: DOCK_NOW } },
  save: { picks: {}, mapSaved: false, save: { bytes: 38_000_000 } },
  guest: { who: 'guest', peers: [], meetingPoints: [], picks: {} },
  'no crew': { who: 'no-crew', peers: [], meetingPoints: [] },
  'not announced': {
    festival: nothing,
    stages: busy.stages.map((s) => ({ ...s, latitude: undefined, longitude: undefined })),
    sets: [], picks: {}, peers: [], meetingPoints: [],
  },
  over: { nowMs: DOCK_NOW + 9 * 86_400_000, peers: [] },
  archived: { nowMs: DOCK_NOW + 9 * 86_400_000, peers: [], festival: { ...busy.festival, archivedAt: '2026-08-09T00:00:00Z' } },
  crowd: { peers: Array.from({ length: 1000 }, (_, n) => dockPeer(`p${n}`, `Friend ${n}`, (n % 40) * 10, n % 200)) },
  long: {
    stages: busy.stages.map((s) => (s.id === 'forest' ? { ...s, name: LONG } : s)),
    sets: busy.sets.map((s) => (s.id === 'pulse' ? { ...s, artist: `${LONG} b2b ${LONG}` } : s)),
    peers: [dockPeer('maya', 'محمد عبد الرحمن', 205, 145), dockPeer('jo', LONG.replaceAll(' ', ''), 62, -78)],
  },
} satisfies Record<string, Partial<MapDockInput>>;

const VIEWS = {
  rest: { kind: 'rest' },
  list: { kind: 'list' },
  stage: { kind: 'stage', id: 'forest' },
  water: { kind: 'near', key: 'water' },
  friend: { kind: 'friend', id: 'maya' },
  meeting: { kind: 'meet', id: 'oak' },
  crew: { kind: 'crew' },
  placing: { kind: 'placing' },
} satisfies Record<string, MapView>;

interface Props {
  evening: keyof typeof CASES;
  view: keyof typeof VIEWS;
  theme: 'stage' | 'daylight';
  textScale: number;
  onAct: (act: DockAction) => void;
}

/** The smallest owner: it keeps the view and measures the box. */
function Evening({ evening, view: first, theme, textScale, onAct }: Props) {
  const [view, setView] = useState<MapView>(VIEWS[first]);
  const [box, setBox] = useState({ width: window.innerWidth, height: window.innerHeight });
  useEffect(() => {
    const measure = () => setBox({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.style.fontSize = `${textScale * 100}%`;
    useUIStore.setState({ theme });
    return () => {
      delete root.dataset.theme;
      root.style.fontSize = '';
      useUIStore.setState({ theme: 'stage' });
    };
  }, [theme, textScale]);
  const model = buildMapDock({ ...busy, ...CASES[evening], view, screen: { ...box, textScale, sosInDock: false } });
  return (
    <main className="fixed inset-0 overflow-hidden bg-bg-primary">
      <MapDock
        model={model}
        crewId="c1"
        top={64}
        onAct={(act) => (act.do === 'view' ? setView(act.view) : onAct(act))}
        onFocusMark={() => {}}
        onHeight={() => {}}
      />
    </main>
  );
}

const meta = {
  title: 'Map/MapDock',
  component: Evening,
  parameters: { layout: 'fullscreen' },
  argTypes: {
    evening: { control: 'select', options: Object.keys(CASES) },
    view: { control: 'select', options: Object.keys(VIEWS) },
    theme: { control: 'inline-radio', options: ['stage', 'daylight'] },
    textScale: { control: { type: 'range', min: 1, max: 2, step: 0.1 } },
  },
  args: { evening: 'busy', view: 'rest', theme: 'stage', textScale: 1, onAct: fn() },
} satisfies Meta<typeof Evening>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Rest: Story = {};
export const RestDaylight: Story = { args: { theme: 'daylight' } };
export const NothingAnnounced: Story = { args: { evening: 'not announced' } };
export const SosFromTheCrew: Story = { args: { evening: 'sos' } };
export const StageCard: Story = { args: { view: 'stage' } };
export const StageCardDaylight: Story = { args: { view: 'stage', theme: 'daylight' } };
export const FriendCard: Story = { args: { view: 'friend' } };
export const Crew: Story = { args: { view: 'crew', evening: 'sharing' } };
export const EverythingAsAList: Story = { args: { view: 'list' } };
export const LargeText: Story = { args: { view: 'stage', textScale: 2 } };
