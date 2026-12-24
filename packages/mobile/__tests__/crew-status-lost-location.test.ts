import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LOST_NO_LOCATION } from '@festie/shared/constants';
import CrewStatus from '../components/CrewStatus';

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  updateMyStatus: vi.fn(async () => 'sent'),
  permission: { status: 'denied' },
  stateCalls: 0,
}));

// CrewStatus is called as a function. Its first state is `showPresets`, open here so the chips render.
vi.mock('react', () => ({
  useEffect: () => {},
  useMemo: (fn: () => unknown) => fn(),
  useState: (v: unknown) => [mocks.stateCalls++ === 0 ? true : v, () => {}],
}));
vi.mock('react-native', () => ({
  AccessibilityInfo: {},
  Alert: {},
  Linking: {},
  Text: 'Text',
  View: 'View',
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('expo-location', () => ({
  Accuracy: {},
  requestForegroundPermissionsAsync: async () => mocks.permission,
  getCurrentPositionAsync: async () => ({ coords: { latitude: 41.88, longitude: -87.62 } }),
}));
vi.mock('@festie/shared/stores', () => ({
  useCrewStore: (selector: (s: unknown) => unknown) =>
    selector({ meetingPoints: [], crewStatuses: [], loadStatuses: async () => {}, updateMyStatus: mocks.updateMyStatus }),
  useFestivalDataStore: (selector: (s: unknown) => unknown) => selector({ currentFestival: null, sets: [], days: [] }),
  useUIStore: { getState: () => ({ showToast: mocks.toast }) },
}));
vi.mock('@festie/shared/hooks', () => ({
  useAutoArrive: () => {},
  useFestival: () => ({ getStageName: () => undefined }),
  useFestivalReadOnly: () => false,
}));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1,
  makeStyles: () => () => ({}),
  typeStyle: () => ({}),
  useTokens: () => ({ iconSize: {}, colors: { accent: {}, text: {} } }),
}));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ success: () => {} }) }));
vi.mock('../hooks/useNow', () => ({ useNow: () => 0 }));
vi.mock('../components/AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('../components/Button', () => ({ default: 'Button' }));
vi.mock('../components/SectionLabel', () => ({ default: 'SectionLabel' }));
vi.mock('../components/crew/CrewFormSheet', () => ({ default: 'CrewFormSheet' }));
vi.mock('../components/TextField', () => ({ default: 'TextField' }));
vi.mock('../components/crew/formStyles', () => ({ crewFormStyles: () => ({}) }));

type Props = { accessibilityLabel?: string; onPress?: () => void };

function pressables(node: unknown): Props[] {
  if (!node || typeof node !== 'object') return [];
  const { type, props } = node as { type?: unknown; props?: Props };
  return [...(type === 'AppPressable' && props ? [props] : []), ...Object.values(node).flatMap(pressables)];
}

async function press(label: RegExp) {
  mocks.stateCalls = 0;
  const chip = pressables(CrewStatus({ crewId: 'c1', currentUserId: 'me' })).find((p) => label.test(p.accessibilityLabel ?? ''));
  chip!.onPress!();
  await vi.waitFor(() => expect(mocks.updateMyStatus).toHaveBeenCalledTimes(1));
  await new Promise((r) => setTimeout(r, 0));
}

describe('the Lost status without a location', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.permission = { status: 'denied' };
  });

  it('warns that the location was not added', async () => {
    await press(/^Lost/);
    expect(mocks.toast).toHaveBeenCalledWith(LOST_NO_LOCATION, { kind: 'warning' });
  });

  it('stays quiet when the location was sent', async () => {
    mocks.permission = { status: 'granted' };
    await press(/^Lost/);
    expect(mocks.updateMyStatus).toHaveBeenCalledWith(
      'c1',
      expect.objectContaining({ position: { lat: 41.88, lng: -87.62 } }),
      'me',
    );
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it('stays quiet for a status that never sends a location', async () => {
    await press(/^At camp/);
    expect(mocks.toast).not.toHaveBeenCalled();
  });
});
