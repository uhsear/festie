import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CrewMeetingPoint } from '@festie/shared/types';
import CrewMeetingPoints from '../components/CrewMeetingPoints';
import { read } from './read-source';

const h = vi.hoisted(() => {
  const state: Record<string, unknown> = {};
  const token: object = new Proxy({}, { get: () => token });
  return {
    state,
    token,
    slots: [] as unknown[],
    at: 0,
    store: Object.assign((selector: (s: Record<string, unknown>) => unknown) => selector(state), { getState: () => state }),
  };
});

// No React renderer in this node harness: state lives in slots, and each screen() call is one render.
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useEffect: () => {},
  useRef: (initial: unknown) => (h.slots[h.at++] ??= { current: initial }),
  useState: (initial: unknown) => {
    const at = h.at++;
    if (!(at in h.slots)) h.slots[at] = initial;
    return [
      h.slots[at],
      (next: unknown) => {
        h.slots[at] = typeof next === 'function' ? (next as (v: unknown) => unknown)(h.slots[at]) : next;
      },
    ];
  },
}));
vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: () => {} },
  Alert: {},
  Linking: {},
  Platform: { OS: 'ios' },
  Text: 'Text',
  View: 'View',
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: 'DateTimePicker', DateTimePickerAndroid: {} }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('expo-location', () => ({}));
vi.mock('expo-router', () => ({ useRouter: () => ({}) }));
vi.mock('@festie/shared/stores', () => ({ useCrewStore: h.store, useUIStore: h.store }));
vi.mock('@festie/shared/hooks', () => ({ useFestivalEnded: () => false, useFestivalReadOnly: () => false }));
vi.mock('@festie/shared/services', () => ({ fetchPastMeetingPoints: async () => [] }));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1,
  makeStyles: () => () => h.token,
  typeStyle: () => ({}),
  useLargeText: () => false,
  useTokens: () => h.token,
}));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ tap: () => {} }) }));
vi.mock('../hooks/useUndoableRemove', () => ({ useUndoableRemove: () => ({ hiddenIds: new Set() }) }));
vi.mock('../hooks/useNow', () => ({ useNow: () => Date.parse('2026-06-01T00:00:00Z') }));
vi.mock('../components/AppSwitch', () => ({ default: 'AppSwitch' }));
vi.mock('../components/AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('../components/Button', () => ({ default: 'Button' }));
vi.mock('../components/EmptyState', () => ({ default: 'EmptyState' }));
vi.mock('../components/CrewSectionPlaceholder', () => ({ default: 'CrewSectionPlaceholder' }));
vi.mock('../components/CrewSyncMarker', () => ({ default: 'CrewSyncMarker' }));
vi.mock('../components/TextField', () => ({ default: 'TextField' }));
vi.mock('../components/RowActions', () => ({ default: 'RowActions' }));
vi.mock('../components/crew/CrewFormSheet', () => ({ default: 'CrewFormSheet' }));

type Props = Record<string, unknown>;

/** The props of every element in a tree, also of those handed over in a prop such as `footer`. */
function elements(node: unknown): Props[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const { props } = node as ReactElement<Props>;
  return [props, ...Object.values(props).flatMap(elements)];
}
const screen = () => {
  h.at = 0;
  return elements(CrewMeetingPoints({ crewId: 'c1', currentUserId: 'u1', isOwner: true }));
};
const find = (key: string, value: string) => screen().find((p) => p[key] === value);
const call = (props: Props | undefined, handler: string, ...args: unknown[]) =>
  (props?.[handler] as (...a: unknown[]) => unknown)(...args);
const type = (testID: string, text: string) => call(find('testID', testID), 'onChangeText', text);
const press = (label: string) => call(find('accessibilityLabel', label), 'onPress');
const sheetOpen = () => screen().find((p) => 'footer' in p)!.visible;
const edit = (name: string) => call(find('name', name), 'onSelect', 'edit');

const point = (id: string, label: string): CrewMeetingPoint => ({
  id,
  crew_id: 'c1',
  created_by: 'u1',
  label,
  location: 'North gate',
  type: 'general',
  meet_at: '2099-06-01T15:00:00.000Z',
  stage_reference: 'Main Stage',
  latitude: 1,
  longitude: 2,
  recurs_daily: false,
  active: true,
  created_at: '2026-06-01T00:00:00Z',
});

const createMeetingPoint = vi.fn();
const updateMeetingPoint = vi.fn();

beforeEach(() => {
  h.slots.length = 0;
  createMeetingPoint.mockReset();
  updateMeetingPoint.mockReset().mockResolvedValue(point('a', 'Gate'));
  Object.assign(h.state, {
    createMeetingPoint,
    updateMeetingPoint,
    crewMembers: [],
    meetingPoints: [point('a', 'Gate'), point('b', 'Tent')],
    sectionStatus: { meetingPoints: 'loaded' },
  });
});

describe('meeting point edit', () => {
  it('sends only the field the user changed', async () => {
    edit('Gate');
    type('mp-label-input', ' West gate ');
    await press('Save meeting point');
    expect(updateMeetingPoint.mock.calls).toEqual([['c1', 'a', { label: 'West gate' }]]);
  });

  it('clears the stage with a new place, and the pin with both coordinates', async () => {
    edit('Gate');
    type('mp-location-input', 'Food court');
    press('Remove pin');
    await press('Save meeting point');
    expect(updateMeetingPoint.mock.calls[0]![2]).toEqual({
      location: 'Food court',
      stageReference: null,
      latitude: null,
      longitude: null,
    });
  });

  it('sends the time fields once the user touches the time', async () => {
    edit('Gate');
    press('No time');
    await press('Save meeting point');
    expect(updateMeetingPoint.mock.calls[0]![2]).toEqual({ meetAt: null, recursDaily: false });
  });

  it('closes an untouched edit without a request, because the server refuses an empty one', async () => {
    edit('Gate');
    expect(sheetOpen()).toBe(true);
    await press('Save meeting point');
    expect(updateMeetingPoint).not.toHaveBeenCalled();
    expect(sheetOpen()).toBe(false);
  });
});

describe('failed meeting point add', () => {
  it('comes back as a new point, never as the values of the row opened meanwhile', async () => {
    let fail!: (e: Error) => void;
    createMeetingPoint.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    press('Add meeting point');
    type('mp-label-input', 'Ferris wheel');
    type('mp-location-input', 'East side');
    press('Add meeting point');
    edit('Tent');
    fail(new Error('boom'));
    await new Promise((r) => setTimeout(r, 0));

    expect(sheetOpen()).toBe(true);
    expect(find('testID', 'mp-label-input')?.value).toBe('Ferris wheel');
    expect(find('accessibilityLabel', 'Save meeting point')).toBeUndefined();
    createMeetingPoint.mockResolvedValueOnce(point('c', 'Ferris wheel'));
    press('Add meeting point');
    expect(createMeetingPoint).toHaveBeenCalledTimes(2);
    expect(updateMeetingPoint).not.toHaveBeenCalled();
  });
});

describe('meeting point row', () => {
  it('lets the type label drop under a long title', () => {
    expect(read('components/CrewMeetingPoints.tsx')).toMatch(/pointTitleRow: \{[^}]*flexWrap: 'wrap'/);
  });
});
