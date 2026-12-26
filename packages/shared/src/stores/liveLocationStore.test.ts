import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { useLiveLocationStore } from './liveLocationStore';
import { LIVE_LOCATION } from '../constants/config';
import type { PeerLocation, SosEntry } from '../types/domain';
import { api } from '../services/api';

vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const NOW = Date.UTC(2026, 5, 6, 12, 0, 0); // fixed reference instant

function isoFor(now: number, ageMs: number): string {
  return new Date(now - ageMs).toISOString();
}

function makePeer(overrides: Partial<PeerLocation> = {}): PeerLocation {
  return {
    crewId: 'crew-1',
    userId: 'user-2',
    username: 'Bob',
    lat: 40.0,
    lng: -74.0,
    accuracy: 5,
    capturedAt: isoFor(NOW, 1_000),
    serverAt: isoFor(NOW, 1_000),
    ...overrides,
  };
}

function makeSos(overrides: Partial<SosEntry> = {}): SosEntry {
  return {
    crewId: 'crew-1',
    userId: 'user-3',
    username: 'Carol',
    message: 'Need help at main stage',
    position: { lat: 40.1, lng: -74.1, accuracy: 8, capturedAt: isoFor(NOW, 500) },
    activityId: 'act-1',
    raisedAt: isoFor(NOW, 500),
    ...overrides,
  };
}

function resetStore() {
  useLiveLocationStore.setState({
    crewId: null,
    sharingCrewId: null,
    shareIntent: null,
    shareEndedReason: null,
    lastSentAt: null,
    lastSentCoord: null,
    peers: {},
    sosByUser: {},
    activeSosList: [],
  });
}

describe('liveLocationStore', () => {
  beforeEach(() => {
    resetStore();
    vi.clearAllMocks();
  });

  describe('initial state', () => {
    it('starts inactive with no crew, no sharing, no peers, no SOS', () => {
      const s = useLiveLocationStore.getState();
      expect(s.crewId).toBeNull();
      expect(s.sharingCrewId).toBeNull();
      expect(s.shareIntent).toBeNull();
      expect(s.lastSentAt).toBeNull();
      expect(s.lastSentCoord).toBeNull();
      expect(s.peers).toEqual({});
      expect(s.sosByUser).toEqual({});
      expect(s.activeSosList).toEqual([]);
    });
  });

  describe('persist middleware (privacy)', () => {
    it('does NOT write anything to localStorage when state changes', () => {
      const setItem = vi.spyOn(Storage.prototype, 'setItem');
      const store = useLiveLocationStore.getState();
      store.setActiveCrew('crew-1');
      store.applyPeerUpdate(makePeer());
      store.startSharing('crew-1');
      store.recordSent({ lat: 1, lng: 2 }, NOW);
      store.applySos(makeSos());
      expect(setItem).not.toHaveBeenCalled();
      setItem.mockRestore();
    });

    it('has no persist API on the store (no rehydrate/getOptions)', () => {
      // A persisted zustand store exposes `persist` on the store object.
      expect((useLiveLocationStore as unknown as { persist?: unknown }).persist).toBeUndefined();
    });
  });

  describe('setActiveCrew', () => {
    it('scopes the store to a crew', () => {
      useLiveLocationStore.getState().setActiveCrew('crew-1');
      expect(useLiveLocationStore.getState().crewId).toBe('crew-1');
    });

    it('is a no-op when the crew is unchanged (does not wipe peers)', () => {
      const store = useLiveLocationStore.getState();
      store.setActiveCrew('crew-1');
      store.applyPeerUpdate(makePeer());
      store.setActiveCrew('crew-1'); // same crew again
      expect(Object.keys(useLiveLocationStore.getState().peers)).toEqual(['user-2']);
    });

    it('crew switch wipes peers, SOS, and sharing — no silent re-share', () => {
      const store = useLiveLocationStore.getState();
      store.setActiveCrew('crew-1');
      store.startSharing('crew-1');
      store.recordSent({ lat: 1, lng: 2 }, NOW);
      store.applyPeerUpdate(makePeer());
      store.applySos(makeSos());

      store.setActiveCrew('crew-2');

      const s = useLiveLocationStore.getState();
      expect(s.crewId).toBe('crew-2');
      // Everything scoped to the previous crew is gone.
      expect(s.peers).toEqual({});
      expect(s.activeSosList).toEqual([]);
      // Critically: sharing does NOT carry over to the new crew.
      expect(s.sharingCrewId).toBeNull();
      expect(s.lastSentAt).toBeNull();
      expect(s.lastSentCoord).toBeNull();
    });

    it('clearing the active crew (null) also wipes scoped state', () => {
      const store = useLiveLocationStore.getState();
      store.setActiveCrew('crew-1');
      store.applyPeerUpdate(makePeer());
      store.applySos(makeSos());
      store.setActiveCrew(null);
      const s = useLiveLocationStore.getState();
      expect(s.crewId).toBeNull();
      expect(s.peers).toEqual({});
      expect(s.activeSosList).toEqual([]);
    });
  });

  describe('startSharing / stopSharing / recordSent', () => {
    it('startSharing sets crewId + sharingCrewId and clears send bookkeeping', () => {
      const store = useLiveLocationStore.getState();
      store.recordSent({ lat: 9, lng: 9 }, 123);
      store.startSharing('crew-1');
      const s = useLiveLocationStore.getState();
      expect(s.crewId).toBe('crew-1');
      expect(s.sharingCrewId).toBe('crew-1');
      expect(s.lastSentAt).toBeNull();
      expect(s.lastSentCoord).toBeNull();
    });

    it('recordSent stores the coord + timestamp', () => {
      useLiveLocationStore.getState().recordSent({ lat: 1.5, lng: -2.5 }, NOW);
      const s = useLiveLocationStore.getState();
      expect(s.lastSentCoord).toEqual({ lat: 1.5, lng: -2.5 });
      expect(s.lastSentAt).toBe(NOW);
    });

    it('stopSharing clears sharing + send bookkeeping but keeps active crew', () => {
      const store = useLiveLocationStore.getState();
      store.startSharing('crew-1');
      store.recordSent({ lat: 1, lng: 2 }, NOW);
      store.stopSharing();
      const s = useLiveLocationStore.getState();
      expect(s.crewId).toBe('crew-1'); // still viewing the crew
      expect(s.sharingCrewId).toBeNull();
      expect(s.lastSentAt).toBeNull();
      expect(s.lastSentCoord).toBeNull();
    });
  });

  describe('share intent vs publisher bookkeeping', () => {
    it('survives stopSharing, so a screen teardown cannot end an opted-in share', () => {
      const store = useLiveLocationStore.getState();
      store.beginShare('crew-1', '2026-06-06T14:00:00.000Z', false);
      store.startSharing('crew-1');
      store.stopSharing();
      expect(useLiveLocationStore.getState().shareIntent?.crewId).toBe('crew-1');
    });
  });

  describe('applyPeerUpdate', () => {
    beforeEach(() => {
      useLiveLocationStore.getState().setActiveCrew('crew-1');
    });

    it('adds a peer keyed by userId', () => {
      useLiveLocationStore.getState().applyPeerUpdate(makePeer());
      expect(useLiveLocationStore.getState().peers['user-2']).toMatchObject({ username: 'Bob' });
    });

    it('upserts (replaces) an existing peer by userId', () => {
      const store = useLiveLocationStore.getState();
      store.applyPeerUpdate(makePeer({ lat: 1 }));
      store.applyPeerUpdate(makePeer({ lat: 2 }));
      expect(Object.keys(useLiveLocationStore.getState().peers)).toHaveLength(1);
      expect(useLiveLocationStore.getState().peers['user-2']!.lat).toBe(2);
    });

    it('crew-scope guard DROPS a peer update targeting a different crew', () => {
      useLiveLocationStore.getState().applyPeerUpdate(makePeer({ crewId: 'crew-OTHER' }));
      expect(useLiveLocationStore.getState().peers).toEqual({});
    });

    it('accepts a peer when no crew is scoped yet (crewId null)', () => {
      resetStore(); // crewId === null
      useLiveLocationStore.getState().applyPeerUpdate(makePeer({ crewId: 'whatever' }));
      expect(useLiveLocationStore.getState().peers['user-2']).toBeDefined();
    });
  });

  describe('removePeer', () => {
    beforeEach(() => {
      useLiveLocationStore.getState().setActiveCrew('crew-1');
    });

    it('removes a present peer', () => {
      const store = useLiveLocationStore.getState();
      store.applyPeerUpdate(makePeer({ userId: 'a' }));
      store.applyPeerUpdate(makePeer({ userId: 'b' }));
      store.removePeer('a');
      expect(Object.keys(useLiveLocationStore.getState().peers)).toEqual(['b']);
    });

    it('is a no-op (same reference) when the peer is absent', () => {
      const store = useLiveLocationStore.getState();
      store.applyPeerUpdate(makePeer({ userId: 'a' }));
      const before = useLiveLocationStore.getState().peers;
      store.removePeer('nope');
      expect(useLiveLocationStore.getState().peers).toBe(before);
    });

    it('keeps only the time of a peer whose connection dropped', () => {
      const store = useLiveLocationStore.getState();
      const lastFix = isoFor(NOW, 10_000);
      store.applyPeerUpdate(makePeer({ userId: 'a', serverAt: lastFix }));
      store.removePeer('a', 'lost');
      expect(useLiveLocationStore.getState().peers).toEqual({});
      expect(useLiveLocationStore.getState().lostContact).toEqual({ a: lastFix });
      // A second signal of the same drop, from another device, changes nothing.
      store.removePeer('a', 'lost');
      expect(useLiveLocationStore.getState().lostContact).toEqual({ a: lastFix });
    });

    it.each(['stop', 'disconnect', 'left', 'kicked'] as const)('keeps nothing of a peer who ended it: %s', (reason) => {
      const store = useLiveLocationStore.getState();
      store.applyPeerUpdate(makePeer({ userId: 'a' }));
      store.removePeer('a', reason);
      expect(useLiveLocationStore.getState().peers).toEqual({});
      expect(useLiveLocationStore.getState().lostContact).toEqual({});
      store.applyPeerUpdate(makePeer({ userId: 'a' }));
      store.removePeer('a', 'lost');
      store.removePeer('a', reason);
      expect(useLiveLocationStore.getState().lostContact).toEqual({});
    });

    it('says nothing about a peer who was never shown, such as one who blocked this person', () => {
      useLiveLocationStore.getState().removePeer('a', 'lost');
      expect(useLiveLocationStore.getState().lostContact).toEqual({});
    });
  });

  describe('sweepStale', () => {
    beforeEach(() => {
      useLiveLocationStore.getState().setActiveCrew('crew-1');
    });

    it('removes peers whose serverAt is older than the TTL (>120s)', () => {
      const store = useLiveLocationStore.getState();
      store.applyPeerUpdate(makePeer({ userId: 'fresh', serverAt: isoFor(NOW, 10_000) }));
      store.applyPeerUpdate(makePeer({ userId: 'stale', serverAt: isoFor(NOW, LIVE_LOCATION.STALE_MS + 1_000) }));
      store.sweepStale(NOW);
      const peers = useLiveLocationStore.getState().peers;
      expect(peers['fresh']).toBeDefined();
      expect(peers['stale']).toBeUndefined();
    });

    it('records only the last fix time of a swept peer; a new fix or a stop clears it', () => {
      const store = useLiveLocationStore.getState();
      const lastFix = isoFor(NOW, LIVE_LOCATION.STALE_MS + 1_000);
      store.applyPeerUpdate(makePeer({ userId: 'gone', serverAt: lastFix }));
      store.sweepStale(NOW);
      expect(useLiveLocationStore.getState().lostContact).toEqual({ gone: lastFix });

      store.applyPeerUpdate(makePeer({ userId: 'gone', serverAt: isoFor(NOW, 0) }));
      expect(useLiveLocationStore.getState().lostContact).toEqual({});

      store.applyPeerUpdate(makePeer({ userId: 'gone', serverAt: lastFix }));
      store.sweepStale(NOW);
      store.removePeer('gone');
      expect(useLiveLocationStore.getState().lostContact).toEqual({});
    });

    it('drops a position when the share it came from is over, however new it is', () => {
      const store = useLiveLocationStore.getState();
      store.applyPeerUpdate(makePeer({ userId: 'over', serverAt: isoFor(NOW, 5_000), expiresAt: isoFor(NOW, 0) }));
      store.applyPeerUpdate(makePeer({ userId: 'runs', serverAt: isoFor(NOW, 5_000), expiresAt: isoFor(NOW, -60_000) }));
      store.sweepStale(NOW);
      expect(Object.keys(useLiveLocationStore.getState().peers)).toEqual(['runs']);
      expect(useLiveLocationStore.getState().lostContact).toEqual({});
    });

    it('keeps a peer exactly at the TTL boundary (not strictly older)', () => {
      const store = useLiveLocationStore.getState();
      store.applyPeerUpdate(makePeer({ userId: 'edge', serverAt: isoFor(NOW, LIVE_LOCATION.STALE_MS) }));
      store.sweepStale(NOW);
      expect(useLiveLocationStore.getState().peers['edge']).toBeDefined();
    });

    it('honors a custom ttlMs override', () => {
      const store = useLiveLocationStore.getState();
      store.applyPeerUpdate(makePeer({ userId: 'p', serverAt: isoFor(NOW, 5_000) }));
      store.sweepStale(NOW, 1_000); // 5s old > 1s ttl
      expect(useLiveLocationStore.getState().peers['p']).toBeUndefined();
    });

    it('is a no-op (same reference) when nothing is stale', () => {
      const store = useLiveLocationStore.getState();
      store.applyPeerUpdate(makePeer({ userId: 'p', serverAt: isoFor(NOW, 1_000) }));
      const before = useLiveLocationStore.getState().peers;
      store.sweepStale(NOW);
      expect(useLiveLocationStore.getState().peers).toBe(before);
    });

    it('keeps a peer whose serverAt is unparseable (non-finite is not "stale")', () => {
      const store = useLiveLocationStore.getState();
      store.applyPeerUpdate(makePeer({ userId: 'bad', serverAt: 'not-a-date' }));
      store.sweepStale(NOW);
      expect(useLiveLocationStore.getState().peers['bad']).toBeDefined();
    });
  });

  describe('applySos / clearSos', () => {
    beforeEach(() => {
      useLiveLocationStore.getState().setActiveCrew('crew-1');
    });

    it('sets the active SOS for the scoped crew', () => {
      useLiveLocationStore.getState().applySos(makeSos());
      expect(useLiveLocationStore.getState().activeSosList[0]).toMatchObject({ username: 'Carol' });
    });

    it('keys SOS by raiser userId and exposes it in sosByUser', () => {
      useLiveLocationStore.getState().applySos(makeSos());
      const s = useLiveLocationStore.getState();
      expect(s.sosByUser['user-3']).toMatchObject({ username: 'Carol' });
      expect(s.activeSosList).toHaveLength(1);
    });

    it('holds multiple concurrent SOS entries keyed by raiser', () => {
      const store = useLiveLocationStore.getState();
      store.applySos(makeSos({ userId: 'user-3', username: 'Carol' }));
      store.applySos(makeSos({ userId: 'user-4', username: 'Dave' }));
      const s = useLiveLocationStore.getState();
      expect(Object.keys(s.sosByUser).sort()).toEqual(['user-3', 'user-4']);
      expect(s.activeSosList).toHaveLength(2);
    });

    it('re-applying the same raiser upserts (replaces) their SOS, not a new slot', () => {
      const store = useLiveLocationStore.getState();
      store.applySos(makeSos({ userId: 'user-3', message: 'first' }));
      store.applySos(makeSos({ userId: 'user-3', message: 'updated' }));
      const s = useLiveLocationStore.getState();
      expect(Object.keys(s.sosByUser)).toEqual(['user-3']);
      expect(s.sosByUser['user-3']!.message).toBe('updated');
    });

    it('lists the most-recent active SOS first (latest raisedAt)', () => {
      const store = useLiveLocationStore.getState();
      store.applySos(makeSos({ userId: 'older', username: 'Old', raisedAt: isoFor(NOW, 10_000) }));
      store.applySos(makeSos({ userId: 'newer', username: 'New', raisedAt: isoFor(NOW, 1_000) }));
      // Newest-first regardless of insertion order.
      const s = useLiveLocationStore.getState();
      expect(s.activeSosList[0]).toMatchObject({ username: 'New' });
      expect(s.activeSosList.map((x) => x.username)).toEqual(['New', 'Old']);
    });

    it('puts the next-newest first after the newest is cleared', () => {
      const store = useLiveLocationStore.getState();
      store.applySos(makeSos({ userId: 'older', username: 'Old', raisedAt: isoFor(NOW, 10_000) }));
      store.applySos(makeSos({ userId: 'newer', username: 'New', raisedAt: isoFor(NOW, 1_000) }));
      store.clearSos('newer');
      expect(useLiveLocationStore.getState().activeSosList[0]).toMatchObject({ username: 'Old' });
    });

    it('crew-scope guard DROPS an SOS targeting a different crew', () => {
      useLiveLocationStore.getState().applySos(makeSos({ crewId: 'crew-OTHER' }));
      expect(useLiveLocationStore.getState().activeSosList).toEqual([]);
      expect(useLiveLocationStore.getState().sosByUser).toEqual({});
    });

    it('accepts an SOS when no crew is scoped yet (crewId null)', () => {
      resetStore();
      useLiveLocationStore.getState().applySos(makeSos({ crewId: 'whatever' }));
      expect(useLiveLocationStore.getState().activeSosList).toHaveLength(1);
    });

    it('clearSos(raiserId) removes just that raiser, leaving others', () => {
      const store = useLiveLocationStore.getState();
      store.applySos(makeSos({ userId: 'user-3' }));
      store.applySos(makeSos({ userId: 'user-4' }));
      store.clearSos('user-3');
      const s = useLiveLocationStore.getState();
      expect(Object.keys(s.sosByUser)).toEqual(['user-4']);
      expect(s.activeSosList[0]).toMatchObject({ userId: 'user-4' });
    });

    it('clearSos() with no arg clears ALL active SOS (socket clear-all path)', () => {
      const store = useLiveLocationStore.getState();
      store.applySos(makeSos({ userId: 'user-3' }));
      store.applySos(makeSos({ userId: 'user-4' }));
      store.clearSos();
      const s = useLiveLocationStore.getState();
      expect(s.sosByUser).toEqual({});
      expect(s.activeSosList).toEqual([]);
    });

    it('clearSos is a no-op (same reference) for an unknown raiser', () => {
      const store = useLiveLocationStore.getState();
      store.applySos(makeSos({ userId: 'user-3' }));
      const before = useLiveLocationStore.getState().sosByUser;
      store.clearSos('nobody');
      expect(useLiveLocationStore.getState().sosByUser).toBe(before);
    });
  });

  describe('reset', () => {
    it('returns the store to the empty baseline', () => {
      const store = useLiveLocationStore.getState();
      store.setActiveCrew('crew-1');
      store.startSharing('crew-1');
      store.recordSent({ lat: 1, lng: 2 }, NOW);
      store.applyPeerUpdate(makePeer());
      store.applySos(makeSos());

      store.reset();

      const s = useLiveLocationStore.getState();
      expect(s.crewId).toBeNull();
      expect(s.sharingCrewId).toBeNull();
      expect(s.lastSentAt).toBeNull();
      expect(s.lastSentCoord).toBeNull();
      expect(s.peers).toEqual({});
      expect(s.activeSosList).toEqual([]);
    });
  });

  describe('loadActiveSos', () => {
    const get = vi.mocked(api.get);

    it('replaces stale entries with the server list', async () => {
      useLiveLocationStore.setState({ crewId: 'crew-1' });
      useLiveLocationStore.getState().applySos(makeSos({ userId: 'stale', raisedAt: isoFor(NOW, 9_000_000) }));
      get.mockResolvedValueOnce({ sos: [makeSos({ userId: 'user-9', raisedAt: isoFor(NOW, 5_000_000) })] });

      await useLiveLocationStore.getState().loadActiveSos('crew-1');

      expect(get).toHaveBeenCalledWith('/crews/crew-1/sos');
      expect(Object.keys(useLiveLocationStore.getState().sosByUser)).toEqual(['user-9']);
    });

    it('ignores the response after a crew switch', async () => {
      useLiveLocationStore.setState({ crewId: 'crew-1' });
      get.mockImplementationOnce(async () => {
        useLiveLocationStore.setState({ crewId: 'crew-2' });
        return { sos: [makeSos()] };
      });

      await useLiveLocationStore.getState().loadActiveSos('crew-1');

      expect(useLiveLocationStore.getState().activeSosList).toEqual([]);
    });

    it('keeps an entry raised after the request started', async () => {
      useLiveLocationStore.setState({ crewId: 'crew-1' });
      get.mockImplementationOnce(async () => {
        useLiveLocationStore.getState().applySos(makeSos({ userId: 'live', raisedAt: new Date(Date.now() + 1000).toISOString() }));
        return { sos: [] };
      });

      await useLiveLocationStore.getState().loadActiveSos('crew-1');

      expect(Object.keys(useLiveLocationStore.getState().sosByUser)).toEqual(['live']);
    });

    it('keeps state on a rejected request', async () => {
      useLiveLocationStore.setState({ crewId: 'crew-1' });
      useLiveLocationStore.getState().applySos(makeSos());
      get.mockRejectedValueOnce(new Error('boom'));
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      await expect(useLiveLocationStore.getState().loadActiveSos('crew-1')).resolves.toBeUndefined();

      expect(useLiveLocationStore.getState().activeSosList).toHaveLength(1);
      warn.mockRestore();
    });

    describe('when the server cannot read its SOS list (503)', () => {
      const unavailable = Object.assign(new Error('down'), { name: 'ApiClientError', status: 503 });

      beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        useLiveLocationStore.setState({ crewId: 'crew-1' });
      });
      afterEach(() => {
        vi.useRealTimers();
        vi.mocked(console.warn).mockRestore();
      });

      it('asks once more after a delay and shows the SOS', async () => {
        get.mockRejectedValueOnce(unavailable).mockResolvedValueOnce({ sos: [makeSos()] });
        await useLiveLocationStore.getState().loadActiveSos('crew-1');
        expect(get).toHaveBeenCalledTimes(1);

        await vi.runAllTimersAsync();

        expect(get).toHaveBeenCalledTimes(2);
        expect(useLiveLocationStore.getState().activeSosList).toHaveLength(1);
      });

      it('stops after one retry', async () => {
        get.mockRejectedValueOnce(unavailable).mockRejectedValueOnce(unavailable);
        await useLiveLocationStore.getState().loadActiveSos('crew-1');
        await vi.runAllTimersAsync();
        expect(get).toHaveBeenCalledTimes(2);
      });

      it('shares one retry between loads that fail together', async () => {
        get.mockRejectedValueOnce(unavailable).mockRejectedValueOnce(unavailable).mockResolvedValueOnce({ sos: [] });
        const { loadActiveSos } = useLiveLocationStore.getState();
        await Promise.all([loadActiveSos('crew-1'), loadActiveSos('crew-1')]);
        await vi.runAllTimersAsync();
        expect(get).toHaveBeenCalledTimes(3);
      });

      it('does not retry after a crew switch', async () => {
        get.mockRejectedValueOnce(unavailable);
        await useLiveLocationStore.getState().loadActiveSos('crew-1');
        useLiveLocationStore.setState({ crewId: 'crew-2' });
        await vi.runAllTimersAsync();
        expect(get).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('share session', () => {
    it('beginShare stores background, defaulting to false, and pause keeps it', () => {
      const store = useLiveLocationStore.getState();
      store.beginShare('crew-1', '2026-06-06T14:00:00.000Z', false);
      expect(useLiveLocationStore.getState().shareIntent?.background).toBe(false);
      store.beginShare('crew-1', '2026-06-06T14:00:00.000Z', false, true);
      expect(useLiveLocationStore.getState().shareIntent?.background).toBe(true);
      store.setSharePaused(true);
      expect(useLiveLocationStore.getState().shareIntent?.background).toBe(true);
    });

    it('keeps the intent and flips paused', () => {
      const store = useLiveLocationStore.getState();
      store.beginShare('crew-1', '2026-06-06T14:00:00.000Z', true);
      store.setSharePaused(true);
      expect(useLiveLocationStore.getState().shareIntent).toEqual({
        crewId: 'crew-1',
        expiresAt: '2026-06-06T14:00:00.000Z',
        paused: true,
        shareBattery: true,
        background: false,
      });
    });

    it('endShare clears the intent and records the reason', () => {
      const store = useLiveLocationStore.getState();
      store.beginShare('crew-1', '2026-06-06T14:00:00.000Z', false);
      store.endShare('expired');
      expect(useLiveLocationStore.getState().shareIntent).toBeNull();
      expect(useLiveLocationStore.getState().shareEndedReason).toBe('expired');
    });

    it('endShare and setSharePaused change nothing without an intent', () => {
      const before = useLiveLocationStore.getState();
      before.endShare('user');
      before.setSharePaused(true);
      expect(useLiveLocationStore.getState().shareEndedReason).toBeNull();
      expect(useLiveLocationStore.getState().shareIntent).toBeNull();
    });

    it('beginShare clears an earlier end reason', () => {
      useLiveLocationStore.setState({ shareEndedReason: 'error' });
      useLiveLocationStore.getState().beginShare('crew-1', '2026-06-06T14:00:00.000Z', false);
      expect(useLiveLocationStore.getState().shareEndedReason).toBeNull();
    });

    it('a crew switch and reset clear the intent', () => {
      const store = useLiveLocationStore.getState();
      store.setActiveCrew('crew-1');
      store.beginShare('crew-1', '2026-06-06T14:00:00.000Z', false);
      useLiveLocationStore.getState().setActiveCrew('crew-2');
      expect(useLiveLocationStore.getState().shareIntent).toBeNull();
      useLiveLocationStore.getState().beginShare('crew-2', '2026-06-06T14:00:00.000Z', false);
      useLiveLocationStore.getState().reset();
      expect(useLiveLocationStore.getState().shareIntent).toBeNull();
    });
  });

  describe('applySosSeen', () => {
    it('merges by userId and ignores an unknown raiser', () => {
      useLiveLocationStore.setState({ crewId: 'crew-1' });
      useLiveLocationStore.getState().applySos(makeSos({ userId: 'raiser' }));
      const store = useLiveLocationStore.getState();
      store.applySosSeen('raiser', [{ userId: 'a', username: 'Ana' }]);
      store.applySosSeen('raiser', [
        { userId: 'a', username: 'Ana' },
        { userId: 'b', username: 'Ben' },
      ]);
      store.applySosSeen('nobody', [{ userId: 'c', username: 'Cat' }]);
      const state = useLiveLocationStore.getState();
      expect(state.sosByUser['raiser']!.seenBy!.map((v) => v.userId).sort()).toEqual(['a', 'b']);
      expect(state.activeSosList[0]!.seenBy).toHaveLength(2);
      expect(state.sosByUser['nobody']).toBeUndefined();
    });
  });
});
