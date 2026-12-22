import { beforeEach, describe, expect, it, vi } from 'vitest';

import { relinkPushToken } from './useMobilePush';

const h = vi.hoisted(() => ({
  store: new Map<string, string>(),
  post: vi.fn(),
  permission: 'granted',
  capture: vi.fn(),
}));
vi.mock('react-native', () => ({ AppState: { addEventListener: vi.fn() }, Platform: { OS: 'android' } }));
vi.mock('expo-device', () => ({ deviceName: 'Pixel' }));
vi.mock('expo-notifications', () => ({
  setNotificationHandler: vi.fn(),
  getPermissionsAsync: async () => ({ status: h.permission }),
  getDevicePushTokenAsync: async () => ({ data: 'token-1' }),
}));
vi.mock('@sentry/react-native', () => ({ captureException: h.capture }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => h.store.get(k) ?? null,
    setItem: async (k: string, v: string) => void h.store.set(k, v),
    removeItem: async (k: string) => void h.store.delete(k),
  },
}));
vi.mock('@festie/shared/services', () => ({
  api: { post: h.post },
  isApiClientError: (e: unknown) => typeof (e as { status?: number })?.status === 'number',
  mapErrorToUserMessage: () => '',
}));

const SAVED = 'festie-push-token';

describe('relinkPushToken', () => {
  beforeEach(() => {
    h.store.clear();
    h.post.mockReset().mockResolvedValue(undefined);
    h.capture.mockReset();
    h.permission = 'granted';
  });

  it('registers an unchanged token again, tied to the session', async () => {
    h.store.set(SAVED, 'token-1');
    await relinkPushToken();
    expect(h.post).toHaveBeenCalledWith(
      '/notifications/token',
      expect.objectContaining({ token: 'token-1', linkSession: true }),
    );
  });

  it('does nothing when notifications are off on this phone', async () => {
    await relinkPushToken();
    h.store.set(SAVED, 'token-1');
    h.permission = 'denied';
    await relinkPushToken();
    expect(h.post).not.toHaveBeenCalled();
  });

  it('turns the switch off when another account holds the token, and keeps it on a network error', async () => {
    h.store.set(SAVED, 'token-1');
    h.post.mockRejectedValueOnce(Object.assign(new Error('offline'), { isNetworkError: true }));
    await relinkPushToken();
    expect(h.store.get(SAVED)).toBe('token-1');
    h.post.mockRejectedValueOnce(Object.assign(new Error('taken'), { status: 400 }));
    await relinkPushToken();
    expect(h.store.has(SAVED)).toBe(false);
    expect(h.capture).not.toHaveBeenCalled();
  });
});
