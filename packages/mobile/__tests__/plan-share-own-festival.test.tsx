// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCrewStore, useFestivalDataStore } from '@festie/shared/stores';
import type { Festival } from '@festie/shared/types';
import { decodePlanSnapshot, extractPlanSnapshotText } from '@festie/shared/utils';
import PlanQRShare from '../components/PlanQRShare';
import SmsHandoff from '../components/SmsHandoff';

const mocks = vi.hoisted(() => {
  const token: object = new Proxy({}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 16 : token) });
  return { token, qrValue: '', host: ({ children }: { children?: ReactNode }) => children ?? null };
});

vi.mock('react-native', () => ({
  AccessibilityInfo: {},
  AppState: {},
  ScrollView: mocks.host,
  Text: mocks.host,
  View: mocks.host,
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
vi.mock('expo-router', () => ({ router: {} }));
vi.mock('expo-sms', () => ({}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('react-native-qrcode-svg', () => ({
  default: ({ value }: { value: string }) => {
    mocks.qrValue = value;
    return null;
  },
}));
vi.mock('../hooks/useTokens', () => ({
  makeStyles: () => () => mocks.token,
  typeStyle: () => ({}),
  useTokens: () => mocks.token,
}));
vi.mock('../hooks/useListBottomInset', () => ({ useListBottomInset: () => 0 }));
vi.mock('../hooks/useAnnounce', () => ({ useAnnounceIos: () => {} }));
vi.mock('../components/manage/FestivalLinkPoster', () => ({ qrQuietZone: () => 0 }));
vi.mock('../components/Button', () => ({ default: () => null }));
vi.mock('../components/EmptyState', () => ({ default: ({ title }: { title: string }) => title }));

/** Festival f1 is on screen; the open crew, with a meeting point and a Plan B, belongs to `festivalId`. */
function openCrewOf(festivalId: string | undefined) {
  // A static render reads each store's initial state, so the test writes there.
  Object.assign(useCrewStore.getInitialState(), {
    activeCrew: { id: 'c1', name: 'Crew', owner: 'u1', members: [], festivalId, homeBasePlanB: 'Top of the hour' },
    meetingPoints: [{ id: 'm1', label: 'Main gate', active: true, meet_at: null, latitude: 1, longitude: 2 }],
  });
}

function qrPlan() {
  renderToStaticMarkup(<PlanQRShare onScan={() => {}} />);
  const decoded = decodePlanSnapshot(extractPlanSnapshotText(mocks.qrValue));
  if (!decoded.ok) throw new Error(decoded.error);
  return decoded.data;
}

describe('sharing a plan while a crew is open', () => {
  beforeEach(() => {
    mocks.qrValue = '';
    const festival = {
      currentFestivalId: 'f1',
      currentFestival: { id: 'f1', name: 'Fest One' } as Festival,
      guestPicks: { f1: { s1: 'must' as const } },
    };
    Object.assign(useFestivalDataStore.getInitialState(), festival);
    // useFestivalStore reads the live state, also in a static render.
    useFestivalDataStore.setState(festival);
  });

  it.each([
    ['the festival on screen', 'f1'],
    ['no festival', undefined],
  ])('sends the meeting point and Plan B of a crew of %s', (_name, festivalId) => {
    openCrewOf(festivalId);
    expect(renderToStaticMarkup(<SmsHandoff />)).toContain('Meet at: Main gate');
    expect(qrPlan()).toMatchObject({ meetingPoint: { label: 'Main gate' }, planB: 'Top of the hour' });
  });

  it('sends neither for a crew of another festival', () => {
    openCrewOf('f2');
    expect(renderToStaticMarkup(<SmsHandoff />)).toBe('No meeting point to text');
    const plan = qrPlan();
    expect(plan.picks).toHaveLength(1);
    expect(plan).not.toHaveProperty('meetingPoint');
    expect(plan).not.toHaveProperty('planB');
  });
});
