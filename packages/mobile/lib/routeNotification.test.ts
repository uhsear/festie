import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routeNotification } from './routeNotification';

const m = vi.hoisted(() => ({
  selectFestival: vi.fn(() => Promise.resolve()),
  selectCrew: vi.fn(() => Promise.resolve()),
  loadActiveSos: vi.fn(() => Promise.resolve()),
  activeCrew: null as { id: string } | null,
  festival: { currentFestivalId: null as string | null, currentFestival: null as { id: string } | null },
}));

vi.mock('@festie/shared/stores', () => ({
  useCrewStore: { getState: () => ({ activeCrew: m.activeCrew, selectCrew: m.selectCrew }) },
  useFestivalStore: { getState: () => ({ ...m.festival, selectFestival: m.selectFestival }) },
  useLiveLocationStore: { getState: () => ({ loadActiveSos: m.loadActiveSos }) },
}));

const push = vi.fn();
const tap = (path: string, extra: Record<string, unknown> = {}) =>
  routeNotification({ push, dismissTo: vi.fn() }, { festivalId: 'f2', deepLink: `https://festie.us${path}`, ...extra });

beforeEach(() => {
  vi.clearAllMocks();
  m.activeCrew = null;
  m.festival = { currentFestivalId: 'f1', currentFestival: { id: 'f1' } };
});

describe('routeNotification', () => {
  it.each([
    ['/map', '/(tabs)/map'],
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
    expect(m.loadActiveSos).not.toHaveBeenCalled();
    expect(m.selectFestival).not.toHaveBeenCalled();
  });

  // The crew does not change, so nothing else would load an SOS that came while the app was in the background.
  it('loads the SOS of the crew that is already open', () => {
    m.activeCrew = { id: 'c1' };
    tap('/crew?sos=u1', { type: 'crew_sos', crewId: 'c1' });
    expect(m.loadActiveSos.mock.calls).toEqual([['c1']]);
    expect(m.selectCrew).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledTimes(1);
  });
});
