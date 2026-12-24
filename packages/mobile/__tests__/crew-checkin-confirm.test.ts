import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CHECKIN_COPY } from '@festie/shared/constants';
import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';
import CrewCheckIn from '../components/CrewCheckIn';
import { read } from './read-source';

const mocks = vi.hoisted(() => ({
  alert: vi.fn(),
  announce: vi.fn(),
  start: vi.fn(),
  done: vi.fn(),
  toast: vi.fn(),
  permission: vi.fn(async () => ({ granted: false })),
  checkin: null as { dueAt: string; minutes: number } | null,
}));

vi.mock('react', () => ({ useCallback: (fn: unknown) => fn, useState: (v: unknown) => [v, () => {}] }));
vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: mocks.announce },
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: mocks.alert },
  Text: 'Text',
  View: 'View',
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('expo-location', () => ({ getForegroundPermissionsAsync: mocks.permission }));
vi.mock('react-native-reanimated', () => ({
  default: { View: 'AnimatedView' },
  FadeIn: { duration: () => undefined },
  FadeOut: { duration: () => undefined },
  LayoutAnimationConfig: 'LayoutAnimationConfig',
}));
vi.mock('@festie/shared/stores', () => ({ useUIStore: { getState: () => ({ showToast: mocks.toast }) } }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => false }));
vi.mock('@festie/shared/hooks', () => ({
  useCheckIn: () => ({ checkin: mocks.checkin, busy: false, start: mocks.start, done: mocks.done }),
  useFestivalReadOnly: () => false,
}));
vi.mock('@festie/shared/services', () => ({ checkinErrorMessage: () => 'could not start', toSosPosition: () => undefined }));
vi.mock('../components/AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('../hooks/useTokens', () => ({
  makeStyles: () => () => ({}),
  typeStyle: () => ({}),
  useTokens: () => ({ iconSize: {}, colors: { accent: {}, text: {} } }),
  MAX_FONT_SCALE: 1,
}));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ success: () => {} }) }));
vi.mock('../hooks/useNow', () => ({ useNow: () => 0 }));

type Props = { accessibilityLabel?: string; onPress?: () => void };

function pressables(node: unknown): Props[] {
  if (!node || typeof node !== 'object') return [];
  const { type, props } = node as { type?: unknown; props?: Props };
  return [...(type === 'AppPressable' && props ? [props] : []), ...Object.values(node).flatMap(pressables)];
}

const render = (solo = false) => CrewCheckIn({ crewId: 'c1', solo });
const tapThirtyMinutes = () => pressables(render())[1]!.onPress!();
const pressInAlert = (text: string) =>
  mocks.alert.mock.calls[0]![2].find((b: { text: string }) => b.text === text).onPress?.();
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.checkin = null;
  mocks.start.mockResolvedValue({ dueAt: '2026-06-06T13:40:00.000Z', minutes: 30 });
});

describe('CrewCheckIn asks before it starts a timer', () => {
  it('a tap alone only asks and sends nothing', async () => {
    tapThirtyMinutes();
    await flush();
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.alert).toHaveBeenCalledTimes(1);
    expect(mocks.alert.mock.calls[0]!.slice(0, 2)).toEqual(['Start a 30 min timer?', CHECKIN_COPY.confirmBody]);
  });

  it('Cancel sends nothing', async () => {
    tapThirtyMinutes();
    pressInAlert('Cancel');
    await flush();
    expect(mocks.start).not.toHaveBeenCalled();
  });

  it('Start sends one request and announces the timer without a second alert', async () => {
    tapThirtyMinutes();
    pressInAlert('Start');
    await flush();
    expect(mocks.start).toHaveBeenCalledTimes(1);
    expect(mocks.start).toHaveBeenCalledWith(30, undefined);
    expect(mocks.alert).toHaveBeenCalledTimes(1);
    expect(mocks.announce).toHaveBeenCalledWith(expect.stringMatching(/^Check-in timer set for /));
  });

  it('warns when no location was saved, unless this crew gets the live location', async () => {
    tapThirtyMinutes();
    pressInAlert('Start');
    await flush();
    expect(mocks.toast).toHaveBeenCalledWith(CHECKIN_COPY.noLocation, { kind: 'warning' });

    mocks.toast.mockClear();
    useLiveLocationStore.getState().beginShare('c1', new Date(Date.now() + 3_600_000).toISOString(), false);
    pressInAlert('Start');
    await flush();
    useLiveLocationStore.getState().reset();
    expect(mocks.start).toHaveBeenCalledTimes(2);
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it('reads the location at the tap, and reads it again after 30 s', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    tapThirtyMinutes();
    expect(mocks.permission).toHaveBeenCalledTimes(1);
    now.mockReturnValue(1_029_000);
    pressInAlert('Start');
    await flush();
    expect(mocks.permission).toHaveBeenCalledTimes(1);

    mocks.alert.mockClear();
    now.mockReturnValue(2_000_000);
    tapThirtyMinutes();
    now.mockReturnValue(2_031_000);
    pressInAlert('Start');
    await flush();
    expect(mocks.permission).toHaveBeenCalledTimes(3);
    now.mockRestore();
  });

  it('a failed start still shows an alert', async () => {
    mocks.start.mockRejectedValue(new Error('offline'));
    tapThirtyMinutes();
    pressInAlert('Start');
    await flush();
    expect(mocks.alert).toHaveBeenLastCalledWith(CHECKIN_COPY.title, 'could not start');
  });

  // Without skipExiting, a tab switch leaves an empty card box behind while the block fades out.
  it('fades only on a swap, not when the card mounts or unmounts', () => {
    expect(JSON.stringify(render())).toContain('"skipEntering":true,"skipExiting":true');
  });

  it('labels the row and each chip as a start action', () => {
    expect(JSON.stringify(render())).toContain('"Start a timer"');
    expect(pressables(render()).map((p) => p.accessibilityLabel)).toEqual([
      'Start a 15 min timer',
      'Start a 30 min timer',
      'Start a 1 hour timer',
      'Start a 2 hour timer',
    ]);
  });
});

describe('CrewCheckIn in a crew of one', () => {
  it('offers no timer, because nobody would get the SOS', () => {
    expect(render(true)).toBeNull();
  });

  it('still shows a running timer, and it can be stopped', async () => {
    mocks.checkin = { dueAt: '2026-06-06T13:40:00.000Z', minutes: 30 };
    mocks.done.mockResolvedValue(true);
    const [ok] = pressables(render(true));
    expect(ok!.accessibilityLabel).toBe(CHECKIN_COPY.okA11y);
    ok!.onPress!();
    await flush();
    expect(mocks.done).toHaveBeenCalledTimes(1);
  });

  it('confirms a stop with a toast, like web', async () => {
    mocks.checkin = { dueAt: '2026-06-06T13:40:00.000Z', minutes: 30 };
    mocks.done.mockResolvedValue(true);
    pressables(render())[0]!.onPress!();
    await flush();
    expect(mocks.toast).toHaveBeenCalledWith(CHECKIN_COPY.done, { kind: 'success' });
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it('counts exactly one member, so an unloaded list keeps the card', () => {
    const find = read('components/crew/CrewFindTab.tsx');
    expect(find).toContain('(s.crewMembers.length ? s.crewMembers : crew.members)?.length === 1');
    expect(find).toContain('<CrewCheckIn crewId={crew.id} solo={solo} />');
  });
});
