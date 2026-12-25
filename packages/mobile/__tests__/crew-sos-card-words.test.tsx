// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { SosEntry } from '@festie/shared/types';
import { ACTIVE_SOS_COPY } from '@festie/shared/constants';
import CrewSos from '../components/CrewSos';

const mocks = vi.hoisted(() => {
  const state: Record<string, unknown> = {};
  // Any token path reads as another token path, so styles resolve without the real theme.
  const token: object = new Proxy({}, { get: () => token });
  return {
    state,
    store: (selector: (s: Record<string, unknown>) => unknown) => selector(state),
    token,
    host: ({ children }: { children?: ReactNode }) => children ?? null,
    none: { default: () => null },
  };
});

vi.mock('react-native', () => ({
  ActivityIndicator: () => null,
  Alert: {},
  Modal: () => null,
  Platform: { OS: 'ios' },
  ScrollView: mocks.host,
  Text: mocks.host,
  View: mocks.host,
}));
vi.mock('expo-router', () => ({ useRouter: () => ({}) }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock('@festie/shared/services', () => ({ clearCrewSos: vi.fn(), sosErrorMessage: vi.fn() }));
vi.mock('@festie/shared/stores', () => ({ useLiveLocationStore: mocks.store }));
vi.mock('../hooks/useTokens', () => ({ makeStyles: () => () => mocks.token, typeStyle: () => ({}), useTokens: () => mocks.token }));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({}) }));
vi.mock('../hooks/useNow', () => ({ useNow: () => 0 }));
vi.mock('../components/AppPressable', () => ({ default: mocks.host }));
vi.mock('../components/MeetingPointCompass', () => mocks.none);

const position = { lat: 1, lng: 2, capturedAt: '' };
function card(over: Partial<SosEntry>): string {
  mocks.state.activeSosList = [{ crewId: 'c1', userId: 'u1', username: 'Dana', raisedAt: '2026-09-04T21:00:00Z', ...over }];
  return renderToStaticMarkup(<CrewSos crewId="c1" currentUserId="me" />);
}

describe('the SOS card on the phone', () => {
  it('says who sent an SOS, with their message', () => {
    expect(card({ message: 'Twisted ankle' })).toMatch(/^Dana sent an SOSTwisted ankle/);
    expect(card({ userId: 'me' })).toMatch(/^You sent an SOSYour crew has been alerted\./);
  });

  it('says a check-in was missed when nobody pressed SOS, and keeps the actions', () => {
    const missed = { message: 'Missed a check-in timer.' };
    const found = card({ ...missed, position });
    expect(found).toMatch(/^Dana missed their check-inTap “Guide me”/);
    expect(found).toContain('Guide me ');
    expect(found).toContain('Mark resolved ');
    expect(card({ ...missed, userId: 'me' })).toMatch(/^You missed your check-inYour crew has been alerted\./);
    expect(card(missed).split(ACTIVE_SOS_COPY.noLocation)).toHaveLength(2);
  });
});
