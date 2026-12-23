import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useUIStore, THEME_STORAGE_KEY, themeModeOf } from './uiStore';
import type { OnlineUser } from '../types/domain';

describe('uiStore', () => {
  beforeEach(() => {
    useUIStore.setState({
      detailSet: null,
      detailAutoSpotify: false,
      connected: false,
      offlineMode: false,
      pendingSync: 0,
      onlineUsers: [],
      toasts: [],
    });
  });

  describe('initial state', () => {
    it('starts with null detailSet', () => {
      expect(useUIStore.getState().detailSet).toBeNull();
    });

    it('starts disconnected', () => {
      expect(useUIStore.getState().connected).toBe(false);
    });

    it('starts online (not offline mode)', () => {
      expect(useUIStore.getState().offlineMode).toBe(false);
    });

    it('starts with 0 pending syncs', () => {
      expect(useUIStore.getState().pendingSync).toBe(0);
    });

    it('starts with empty onlineUsers', () => {
      expect(useUIStore.getState().onlineUsers).toEqual([]);
    });

    it('starts with detailAutoSpotify false', () => {
      expect(useUIStore.getState().detailAutoSpotify).toBe(false);
    });
  });

  describe('setDetailSet', () => {
    it('sets the detail set', () => {
      const mockSet = { id: 'set-1' } as any;
      useUIStore.getState().setDetailSet(mockSet);
      expect(useUIStore.getState().detailSet).toEqual(mockSet);
    });

    it('clears the detail set with null', () => {
      useUIStore.getState().setDetailSet({ id: 'set-1' } as any);
      useUIStore.getState().setDetailSet(null);
      expect(useUIStore.getState().detailSet).toBeNull();
    });
  });

  describe('setDetailAutoSpotify', () => {
    it('sets auto-spotify to true', () => {
      useUIStore.getState().setDetailAutoSpotify(true);
      expect(useUIStore.getState().detailAutoSpotify).toBe(true);
    });

    it('sets auto-spotify to false', () => {
      useUIStore.getState().setDetailAutoSpotify(true);
      useUIStore.getState().setDetailAutoSpotify(false);
      expect(useUIStore.getState().detailAutoSpotify).toBe(false);
    });
  });

  describe('setConnected', () => {
    it('sets connected to true', () => {
      useUIStore.getState().setConnected(true);
      expect(useUIStore.getState().connected).toBe(true);
    });

    it('sets connected to false', () => {
      useUIStore.getState().setConnected(true);
      useUIStore.getState().setConnected(false);
      expect(useUIStore.getState().connected).toBe(false);
    });
  });

  describe('setOfflineMode', () => {
    it('sets offline mode to true', () => {
      useUIStore.getState().setOfflineMode(true);
      expect(useUIStore.getState().offlineMode).toBe(true);
    });

    it('sets offline mode to false', () => {
      useUIStore.getState().setOfflineMode(true);
      useUIStore.getState().setOfflineMode(false);
      expect(useUIStore.getState().offlineMode).toBe(false);
    });
  });

  describe('setPendingSync', () => {
    it('sets the pending sync count', () => {
      useUIStore.getState().setPendingSync(5);
      expect(useUIStore.getState().pendingSync).toBe(5);
    });

    it('sets to zero', () => {
      useUIStore.getState().setPendingSync(3);
      useUIStore.getState().setPendingSync(0);
      expect(useUIStore.getState().pendingSync).toBe(0);
    });
  });

  describe('setOnlineUsers', () => {
    it('replaces the entire online users list', () => {
      const users: OnlineUser[] = [
        { id: 'u1', status: 'online' },
        { id: 'u2', status: 'away' },
      ];
      useUIStore.getState().setOnlineUsers(users);
      expect(useUIStore.getState().onlineUsers).toEqual(users);
    });

    it('clears with empty array', () => {
      useUIStore.getState().setOnlineUsers([{ id: 'u1', status: 'online' }]);
      useUIStore.getState().setOnlineUsers([]);
      expect(useUIStore.getState().onlineUsers).toEqual([]);
    });
  });

  describe('addOnlineUser', () => {
    it('adds a new user to the list', () => {
      const user: OnlineUser = { id: 'u1', name: 'Alice', status: 'online' };
      useUIStore.getState().addOnlineUser(user);
      expect(useUIStore.getState().onlineUsers).toHaveLength(1);
      expect(useUIStore.getState().onlineUsers[0]).toEqual(user);
    });

    it('updates existing user instead of duplicating', () => {
      const user1: OnlineUser = { id: 'u1', name: 'Alice', status: 'online' };
      const user1Updated: OnlineUser = { id: 'u1', name: 'Alice', status: 'away' };
      useUIStore.getState().addOnlineUser(user1);
      useUIStore.getState().addOnlineUser(user1Updated);
      expect(useUIStore.getState().onlineUsers).toHaveLength(1);
      expect(useUIStore.getState().onlineUsers[0]!.status).toBe('away');
    });

    it('appends a different user', () => {
      useUIStore.getState().addOnlineUser({ id: 'u1', status: 'online' });
      useUIStore.getState().addOnlineUser({ id: 'u2', status: 'online' });
      expect(useUIStore.getState().onlineUsers).toHaveLength(2);
    });
  });

  describe('removeOnlineUser', () => {
    it('removes a user by id', () => {
      useUIStore.getState().setOnlineUsers([
        { id: 'u1', status: 'online' },
        { id: 'u2', status: 'online' },
      ]);
      useUIStore.getState().removeOnlineUser('u1');
      expect(useUIStore.getState().onlineUsers).toHaveLength(1);
      expect(useUIStore.getState().onlineUsers[0]!.id).toBe('u2');
    });

    it('does nothing when user not found', () => {
      useUIStore.getState().setOnlineUsers([{ id: 'u1', status: 'online' }]);
      useUIStore.getState().removeOnlineUser('u999');
      expect(useUIStore.getState().onlineUsers).toHaveLength(1);
    });
  });

  describe('toasts', () => {
    it('queues a toast with defaults and a unique id', () => {
      const id = useUIStore.getState().showToast('Reminder set');
      const toasts = useUIStore.getState().toasts;
      expect(toasts).toHaveLength(1);
      expect(toasts[0]!.message).toBe('Reminder set');
      expect(toasts[0]!.kind).toBe('info');
      expect(toasts[0]!.durationMs).toBe(3000);
      expect(toasts[0]!.id).toBe(id);
    });

    it('keeps error and warning toasts up for 5 s', () => {
      useUIStore.getState().showToast('Failed', { kind: 'error' });
      useUIStore.getState().showToast('Careful', { kind: 'warning' });
      const [e, w] = useUIStore.getState().toasts;
      expect(e!.durationMs).toBe(5000);
      expect(w!.durationMs).toBe(5000);
    });

    it('keeps only the newest 3 toasts', () => {
      for (const m of ['A', 'B', 'C', 'D']) useUIStore.getState().showToast(m);
      expect(useUIStore.getState().toasts.map((t) => t.message)).toEqual(['B', 'C', 'D']);
    });

    it('never evicts an undo toast, because its delayed delete is still pending', () => {
      for (const m of ['Tent', 'Cooler', 'Chairs', 'Lantern']) useUIStore.getState().showToast(m, { onUndo: vi.fn() });
      expect(useUIStore.getState().toasts.map((t) => t.message)).toEqual(['Tent', 'Cooler', 'Chairs', 'Lantern']);
    });

    it('evicts plain toasts around an undo toast', () => {
      useUIStore.getState().showToast('Removed Tent', { onUndo: vi.fn() });
      for (const m of ['A', 'B', 'C']) useUIStore.getState().showToast(m);
      expect(useUIStore.getState().toasts.map((t) => t.message)).toEqual(['Removed Tent', 'B', 'C']);
    });

    it('lengthens the default duration for a long message, capped at 10 s', () => {
      useUIStore.getState().showToast('x'.repeat(100), { kind: 'success' });
      useUIStore.getState().showToast('x'.repeat(500), { kind: 'error' });
      const [a, b] = useUIStore.getState().toasts;
      expect(a!.durationMs).toBe(7500);
      expect(b!.durationMs).toBe(10000);
    });

    it('honors kind and durationMs options', () => {
      useUIStore.getState().showToast('Saved', { kind: 'success', durationMs: 1000 });
      const t = useUIStore.getState().toasts[0]!;
      expect(t.kind).toBe('success');
      expect(t.durationMs).toBe(1000);
    });

    it('assigns increasing ids and dismisses by id', () => {
      const a = useUIStore.getState().showToast('A');
      const b = useUIStore.getState().showToast('B');
      expect(b).toBeGreaterThan(a);
      expect(useUIStore.getState().toasts).toHaveLength(2);
      useUIStore.getState().dismissToast(a);
      const remaining = useUIStore.getState().toasts;
      expect(remaining).toHaveLength(1);
      expect(remaining[0]!.id).toBe(b);
    });

    it('keeps onUndo on the queued toast', () => {
      const onUndo = vi.fn();
      useUIStore.getState().showToast('Removed Tent', { onUndo });
      useUIStore.getState().toasts[0]!.onUndo?.();
      expect(onUndo).toHaveBeenCalledTimes(1);
    });
  });

  describe('haptics preference', () => {
    it('defaults to enabled and flips with setHapticsEnabled', () => {
      expect(useUIStore.getState().hapticsEnabled).toBe(true);
      useUIStore.getState().setHapticsEnabled(false);
      expect(useUIStore.getState().hapticsEnabled).toBe(false);
      useUIStore.getState().setHapticsEnabled(true);
    });
  });

  describe('wrap handle preference', () => {
    it('defaults to false, flips with setWrapShowHandle and persists', () => {
      expect(useUIStore.getState().wrapShowHandle).toBe(false);
      useUIStore.getState().setWrapShowHandle(true);
      expect(useUIStore.getState().wrapShowHandle).toBe(true);
      expect(JSON.parse(localStorage.getItem(THEME_STORAGE_KEY)!).state.wrapShowHandle).toBe(true);
      useUIStore.getState().setWrapShowHandle(false);
    });
  });

  describe('theme preference', () => {
    it('defaults to stage and persists only theme, followSystemTheme, hapticsEnabled and wrapShowHandle', () => {
      useUIStore.getState().setTheme('stage');
      expect(useUIStore.getState().theme).toBe('stage');
      useUIStore.getState().setTheme('daylight');
      useUIStore.getState().showToast('not persisted');
      expect(useUIStore.getState().theme).toBe('daylight');
      const parsed = JSON.parse(localStorage.getItem(THEME_STORAGE_KEY)!);
      expect(parsed.state).toEqual({ theme: 'daylight', followSystemTheme: false, hapticsEnabled: true, wrapShowHandle: false, crewBadgeSeen: {} });
      useUIStore.getState().setTheme('stage');
    });

    it('setThemeMode(system) follows the OS scheme and setTheme leaves system mode', () => {
      useUIStore.getState().setThemeMode('system');
      expect(useUIStore.getState().followSystemTheme).toBe(true);
      expect(themeModeOf(useUIStore.getState())).toBe('system');
      useUIStore.getState().applySystemScheme('light');
      expect(useUIStore.getState().theme).toBe('daylight');
      useUIStore.getState().applySystemScheme('dark');
      expect(useUIStore.getState().theme).toBe('stage');
      useUIStore.getState().applySystemScheme('light');
      useUIStore.getState().setTheme('stage');
      expect(useUIStore.getState().followSystemTheme).toBe(false);
      expect(themeModeOf(useUIStore.getState())).toBe('stage');
    });

    it('applySystemScheme changes nothing while followSystemTheme is false', () => {
      useUIStore.getState().setTheme('stage');
      useUIStore.getState().applySystemScheme('light');
      expect(useUIStore.getState().theme).toBe('stage');
    });

    it('setThemeMode with a fixed theme sets it and clears system mode', () => {
      useUIStore.getState().setThemeMode('system');
      useUIStore.getState().setThemeMode('daylight');
      expect(useUIStore.getState().theme).toBe('daylight');
      expect(useUIStore.getState().followSystemTheme).toBe(false);
      useUIStore.getState().setTheme('stage');
    });
  });

  describe('introReplay', () => {
    it('defaults to false, sets, and is never persisted', () => {
      expect(useUIStore.getState().introReplay).toBe(false);
      useUIStore.getState().setIntroReplay(true);
      expect(useUIStore.getState().introReplay).toBe(true);
      useUIStore.getState().setTheme('daylight');
      const parsed = JSON.parse(localStorage.getItem(THEME_STORAGE_KEY)!);
      expect(parsed.state).toEqual({ theme: 'daylight', followSystemTheme: false, hapticsEnabled: true, wrapShowHandle: false, crewBadgeSeen: {} });
      useUIStore.getState().setTheme('stage');
      useUIStore.getState().setIntroReplay(false);
    });
  });

  describe('markCrewBadgeSeen', () => {
    beforeEach(() => useUIStore.setState({ crewBadgeSeen: {} }));

    it('merges patches into the crew entry', () => {
      useUIStore.getState().markCrewBadgeSeen('c1', { pollIds: ['p1'] });
      useUIStore.getState().markCrewBadgeSeen('c1', { balanceCents: 500 });
      expect(useUIStore.getState().crewBadgeSeen.c1).toEqual({ pollIds: ['p1'], balanceCents: 500 });
    });

    it('keeps the newest 100 pollIds', () => {
      const ids = Array.from({ length: 105 }, (_, i) => `p${i}`);
      useUIStore.getState().markCrewBadgeSeen('c1', { pollIds: ids });
      const kept = useUIStore.getState().crewBadgeSeen.c1!.pollIds;
      expect(kept).toHaveLength(100);
      expect(kept[99]).toBe('p104');
    });

    it('keeps the same crewBadgeSeen object for an unchanged patch', () => {
      useUIStore.getState().markCrewBadgeSeen('c1', { pollIds: ['p1'], balanceCents: 5 });
      const before = useUIStore.getState().crewBadgeSeen;
      useUIStore.getState().markCrewBadgeSeen('c1', { pollIds: ['p1'], balanceCents: 5 });
      expect(useUIStore.getState().crewBadgeSeen).toBe(before);
    });
  });
});
