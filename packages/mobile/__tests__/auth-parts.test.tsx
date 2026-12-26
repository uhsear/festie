// The switch above both forms, and the invite of a crew that has no room.
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { AUTH_COPY } from '@festie/shared/constants';
import AuthTabs from '../components/AuthTabs';
import InviteCard from '../components/InviteCard';

const h = vi.hoisted(() => ({ replace: vi.fn(), tap: (_tab: string) => {}, spotsLeft: 0 }));

vi.mock('react-native', () => {
  const Words = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return { Text: Words, View: Words, Platform: { OS: 'ios' } };
});
vi.mock('expo-router', () => ({ useRouter: () => ({ replace: h.replace }) }));
vi.mock('../components/SegmentedControl', () => ({
  default: ({ onChange }: { onChange: (tab: string) => void }) => {
    h.tap = onChange;
    return null;
  },
}));
vi.mock('@festie/shared/stores', () => ({ useAuthStore: () => null, useFestivalDataStore: {}, useUIStore: {} }));
vi.mock('@festie/shared/hooks', () => ({
  useInvitePreview: () => ({
    status: 'ready',
    preview: {
      crewName: 'Night Owls',
      ownerName: 'riley',
      memberCount: 10 - h.spotsLeft,
      maxMembers: 10,
      spotsLeft: h.spotsLeft,
      festivalId: null,
      festivalName: null,
      startDate: null,
      endDate: null,
      expiresAt: null,
    },
  }),
}));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1,
  makeStyles: () => () => ({ bigName: {}, longName: {} }),
  typeScaleCap: () => 1,
  typeStyle: () => ({}),
  useTokens: () => ({ iconSize: {}, colors: { text: {} } }),
}));
vi.mock('../hooks/useAnnounce', () => ({ useAnnounceIos: () => {} }));
vi.mock('../components/Button', () => ({ default: () => null }));
vi.mock('../components/Sign', () => ({ default: () => null }));

describe('AuthTabs', () => {
  it.each([
    ['login', 'register', '/(auth)/register'],
    ['register', 'login', '/(auth)/login'],
  ] as const)('on %s it keeps the typed form when you tap the open half, and opens the other one', (active, other, path) => {
    h.replace.mockClear();
    renderToStaticMarkup(<AuthTabs active={active} />);
    h.tap(active);
    expect(h.replace).not.toHaveBeenCalled();
    h.tap(other);
    expect(h.replace.mock.calls).toEqual([[path]]);
  });
});

describe('InviteCard', () => {
  it.each([
    ['above a form', false],
    ['on the join screen', true],
  ])('%s it says "saved you a spot" only while the crew has room', (_name, page) => {
    h.spotsLeft = 6;
    const open: string = renderToStaticMarkup(<InviteCard code="ABC123" page={page} />);
    expect(open).toContain('Night Owls');
    expect(open).toContain(AUTH_COPY.inviteSavedSpot);
    h.spotsLeft = 0;
    const full: string = renderToStaticMarkup(<InviteCard code="ABC123" page={page} />);
    expect(full).toContain('Night Owls');
    expect(full).toContain('full');
    expect(full).not.toContain(AUTH_COPY.inviteSavedSpot);
  });
});
