import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routeNotification } from './routeNotification';

const m = vi.hoisted(() => ({
  selectFestival: vi.fn(() => Promise.resolve()),
  selectCrew: vi.fn(() => Promise.resolve()),
  festival: { currentFestivalId: null as string | null, currentFestival: null as { id: string } | null },
}));

vi.mock('@festie/shared/stores', () => ({
  useCrewStore: { getState: () => ({ activeCrew: null, selectCrew: m.selectCrew }) },
  useFestivalStore: { getState: () => ({ ...m.festival, selectFestival: m.selectFestival }) },
  useLiveLocationStore: { getState: () => ({ loadActiveSos: vi.fn() }) },
}));

const push = vi.fn();
const tap = (path: string, extra: Record<string, unknown> = {}) =>
  routeNotification({ push, dismissTo: vi.fn() }, { festivalId: 'f2', deepLink: `https://festie.us${path}`, ...extra });

beforeEach(() => {
  vi.clearAllMocks();
  m.festival = { currentFestivalId: 'f1', currentFestival: { id: 'f1' } };
});

describe('routeNotification', () => {
  it.each([
    ['/map', '/map'],
    ['/picks', '/(tabs)/picks'],
    ['/timeline', '/timeline'],
    ['/festival-mode', '/festival-mode'],
    ['/?festival=f2', '/(tabs)'],
  ])('opens %s on the festival the notification is about', (path, href) => {
    tap(path);
    expect(m.selectFestival).toHaveBeenCalledWith('f2');
    expect(push).toHaveBeenCalledWith(href);
  });

  it.each(['/map', '/?festival=f2'])('does not refetch the festival that is already open for %s', (path) => {
    m.festival = { currentFestivalId: 'f2', currentFestival: { id: 'f2' } };
    tap(path);
    expect(m.selectFestival).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['is chosen but not loaded', 'f2', null],
    ['is still loaded while another one opens', 'f3', { id: 'f2' }],
  ])('selects the festival when it %s', (_case, currentFestivalId, currentFestival) => {
    m.festival = { currentFestivalId, currentFestival };
    tap('/map');
    expect(m.selectFestival).toHaveBeenCalledWith('f2');
  });

  it.each(['/wrap?festival=f2', '/rate?festival=f2', '/crew', '/set/s1', '/join/ABC123'])(
    'leaves the open festival alone for %s',
    (path) => {
      tap(path);
      expect(m.selectFestival).not.toHaveBeenCalled();
      expect(push).toHaveBeenCalledTimes(1);
    },
  );

  it('switches the crew, not the festival, for an SOS', () => {
    tap('/crew?sos=u1', { type: 'crew_sos', crewId: 'c1' });
    expect(m.selectCrew).toHaveBeenCalledWith('c1');
    expect(m.selectFestival).not.toHaveBeenCalled();
  });
});
