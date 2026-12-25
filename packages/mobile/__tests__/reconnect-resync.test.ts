import { describe, expect, it } from 'vitest';
import { read } from './read-source';


const between = (src: string, from: string, to: string) => {
  const start = src.indexOf(from);
  const end = src.indexOf(to, start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return src.slice(start, end);
};

describe('a change that waits after one failed request', () => {
  // shared useOffline.test.ts runs the probe itself; here only the phone's part of it.
  it('is retried by the shared probe while the app is in the foreground, and never in the background', () => {
    const drain = between(read('app/_layout.tsx'), 'function useQueueDrain(', 'const useLastNotificationResponse');
    expect(drain).toContain("startOfflineProbe(() => AppState.currentState === 'active')");
    expect(drain).toContain("AppState.addEventListener('change', probe.check)");
    expect(drain).toContain('probe.stop();');
  });
});

describe('t56 mobile reconnect resync', () => {
  const src = read('../shared/src/hooks/useRealtimeSync.ts');

  it('a reconnect re-reads picks and crews inside handleConnect', () => {
    const body = between(src, 'const handleConnect = () => {', 'const handleDisconnect = () => {');
    expect(body).toContain('if (connectedBefore)');
    expect(body).toContain('reloadProfiles();');
    expect(body).toContain('reloadCrews();');
    expect(body).toContain('RECONNECT_FESTIVAL_RELOAD_GAP_MS');
  });

  it('a failed socket token refresh is logged, not swallowed', () => {
    const refresh = read('../shared/src/services/socket.ts');
    expect(refresh).toContain('refreshToken()');
    expect(refresh).not.toContain('.catch(() => {})');
    expect(refresh).toContain("console.warn('socket token refresh failed; realtime paused until the next request'");
  });
});
