import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { PushTarget } from '@festie/shared/utils/pushTarget';

const selectCrew = vi.fn().mockResolvedValue(undefined);
const selectFestival = vi.fn().mockResolvedValue(undefined);
const loadFestivals = vi.fn().mockResolvedValue(undefined);
let activeCrewId: string | null = 'c1';
const festivals: unknown[] = [];
let currentFestivalId: string | null = null;
let currentFestival: { id: string } | null = null;

vi.mock('@festie/shared/stores', () => ({
  useCrewStore: { getState: () => ({ activeCrew: activeCrewId ? { id: activeCrewId } : null, selectCrew }) },
  useFestivalStore: {
    getState: () => ({ festivals, loadFestivals, selectFestival, currentFestivalId, currentFestival }),
  },
}));

import { pushTargetPath, openInboxItem, inboxItemHasTarget } from './pushTargetPath';
import type { InboxItem } from '@festie/shared/stores/inboxStore';

const item = (over: Partial<InboxItem>): InboxItem => ({
  id: 'n1',
  type: 'set_reminder',
  title: 't',
  body: 'b',
  createdAt: '2026-11-01T00:00:00.000Z',
  data: {},
  ...over,
});

describe('pushTargetPath', () => {
  it.each<[PushTarget, unknown]>([
    [{ kind: 'set', setId: 's1' }, { to: '/set/s1' }],
    [{ kind: 'festival', festivalId: 'f1' }, { to: '/' }],
    [{ kind: 'crew' }, { to: '/crew' }],
    [{ kind: 'crew', sosUserId: 'u9' }, { to: '/crew', search: { sos: 'u9' } }],
    [{ kind: 'join', code: 'ABC' }, { to: '/join/ABC', external: true }],
    [{ kind: 'screen', screen: 'find' }, { to: '/crew', search: { tab: 'find' } }],
    [{ kind: 'screen', screen: 'plan-share' }, { to: '/crew', search: { tab: 'plan' } }],
    [{ kind: 'screen', screen: 'picks' }, { to: '/picks' }],
    [{ kind: 'screen', screen: 'compare' }, { to: '/compare' }],
    [{ kind: 'screen', screen: 'wrap' }, { to: '/wrap' }],
    [{ kind: 'screen', screen: 'wrap', festivalId: 'f1' }, { to: '/wrap', search: { festival: 'f1' } }],
    [{ kind: 'screen', screen: 'rate', festivalId: 'f1' }, { to: '/rate', search: { festival: 'f1' } }],
    [{ kind: 'screen', screen: 'crew-plan' }, { to: '/crew-plan' }],
    [{ kind: 'screen', screen: 'festival-mode' }, { to: '/festival-mode' }],
    [{ kind: 'screen', screen: 'grid' }, { to: '/grid' }],
    [{ kind: 'screen', screen: 'timeline' }, { to: '/timeline' }],
    [{ kind: 'screen', screen: 'map' }, { to: '/map' }],
    [{ kind: 'screen', screen: 'privacy' }, { to: '/privacy.html', external: true }],
  ])('maps %j', (target, expected) => {
    expect(pushTargetPath(target)).toEqual(expected);
  });
});

describe('openInboxItem', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    activeCrewId = 'c1';
    currentFestivalId = null;
    currentFestival = null;
  });

  it('navigates to a set', () => {
    const navigate = vi.fn();
    openInboxItem(item({ data: { setId: 's1' } }), navigate);
    expect(navigate).toHaveBeenCalledWith({ to: '/set/s1' });
  });

  it('does nothing for an item with no target', () => {
    const navigate = vi.fn();
    openInboxItem(item({ data: {} }), navigate);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('switches crew for an SOS row from another crew', () => {
    const navigate = vi.fn();
    openInboxItem(
      item({ type: 'crew_sos', data: { crewId: 'c2', deepLink: 'https://festie.us/crew?sos=u9' } }),
      navigate,
    );
    expect(selectCrew).toHaveBeenCalledWith('c2');
    expect(navigate).toHaveBeenCalledWith({ to: '/crew', search: { sos: 'u9' } });
  });

  it('does not switch crew when it already matches', () => {
    const data = { crewId: 'c1', deepLink: 'https://festie.us/crew?sos=u9' };
    openInboxItem(item({ type: 'crew_sos', data }), vi.fn());
    expect(selectCrew).not.toHaveBeenCalled();
  });

  it('selects the festival for a festival target', async () => {
    const navigate = vi.fn();
    openInboxItem(item({ type: 'lineup_drop', data: { festivalId: 'f1' } }), navigate);
    await vi.waitFor(() => expect(selectFestival).toHaveBeenCalledWith('f1'));
    expect(loadFestivals).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith({ to: '/' });
  });

  it.each(['/map', '/picks', '/timeline', '/festival-mode'])('selects the other festival a %s link is about', async (path) => {
    currentFestivalId = 'f1';
    currentFestival = { id: 'f1' };
    const navigate = vi.fn();
    openInboxItem(item({ data: { festivalId: 'f2', deepLink: `https://festie.us${path}` } }), navigate);
    await vi.waitFor(() => expect(selectFestival).toHaveBeenCalledWith('f2'));
    expect(navigate).toHaveBeenCalledWith({ to: path });
  });

  it.each([undefined, 'https://festie.us/map'])('does not refetch the festival that is already open (%s)', async (deepLink) => {
    currentFestivalId = 'f1';
    currentFestival = { id: 'f1' };
    const navigate = vi.fn();
    openInboxItem(item({ data: { festivalId: 'f1', deepLink } }), navigate);
    await Promise.resolve();
    expect(loadFestivals).not.toHaveBeenCalled();
    expect(selectFestival).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalled();
  });

  it.each([
    ['is chosen but not loaded', 'f2', null],
    ['is still loaded while another one opens', 'f3', { id: 'f2' }],
  ])('selects the festival when it %s', async (_case, id, loaded) => {
    currentFestivalId = id;
    currentFestival = loaded;
    openInboxItem(item({ data: { festivalId: 'f2', deepLink: 'https://festie.us/map' } }), vi.fn());
    await vi.waitFor(() => expect(selectFestival).toHaveBeenCalledWith('f2'));
  });

  it.each(['/wrap?festival=f2', '/rate?festival=f2'])('leaves the open festival alone for %s', async (path) => {
    openInboxItem(item({ data: { festivalId: 'f2', deepLink: `https://festie.us${path}` } }), vi.fn());
    await Promise.resolve();
    expect(loadFestivals).not.toHaveBeenCalled();
    expect(selectFestival).not.toHaveBeenCalled();
  });
});

describe('inboxItemHasTarget', () => {
  it('is true when the item names a set', () => {
    expect(inboxItemHasTarget(item({ data: { setId: 's1' } }))).toBe(true);
  });
  it('is true for an SOS row that names a crew', () => {
    expect(inboxItemHasTarget(item({ type: 'crew_sos', data: { crewId: 'c1' } }))).toBe(true);
  });
  it('is false when nothing resolves, so the row must not look tappable', () => {
    expect(inboxItemHasTarget(item({ data: {} }))).toBe(false);
  });
});
