import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, it, expect, vi, beforeEach } from 'vitest';

type Listener = (event: unknown) => void;

const source = readFileSync(resolve(__dirname, '../../public/push-sw.js'), 'utf8');

type FakeClient = {
  focus?: () => Promise<void>;
  navigate?: (u: string) => Promise<FakeClient | null>;
  focused?: boolean;
  visibilityState?: string;
  postMessage?: (msg: unknown, transfer?: unknown[]) => void;
};

function setup(clients: FakeClient[] = []) {
  const listeners: Record<string, Listener> = {};
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const openWindow = vi.fn().mockResolvedValue(undefined);
  const fakeSelf = {
    addEventListener: (type: string, fn: Listener) => {
      listeners[type] = fn;
    },
    registration: { showNotification },
    location: { origin: 'https://festie.us' },
    clients: { matchAll: vi.fn().mockResolvedValue(clients), openWindow },
  };
  runInNewContext(source, { self: fakeSelf, URL, MessageChannel, setTimeout, clearTimeout });
  return { listeners, showNotification, openWindow };
}

async function click(listeners: Record<string, Listener>, url: string | undefined) {
  const waits: Promise<unknown>[] = [];
  const close = vi.fn();
  listeners.notificationclick!({
    notification: { close, data: { url } },
    waitUntil: (p: Promise<unknown>) => waits.push(p),
  });
  await Promise.all(waits);
  return close;
}

describe('push-sw.js', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it('shows a notification with title, body, tag and data.url', async () => {
    const waits: Promise<unknown>[] = [];
    ctx.listeners.push!({
      data: { json: () => ({ title: 'Peggy Gou', body: 'Moved', tag: 't1', url: 'https://festie.us/set/s1' }) },
      waitUntil: (p: Promise<unknown>) => waits.push(p),
    });
    await Promise.all(waits);
    expect(ctx.showNotification).toHaveBeenCalledWith(
      'Peggy Gou',
      expect.objectContaining({ body: 'Moved', tag: 't1', data: { url: 'https://festie.us/set/s1' } }),
    );
  });

  it('shows the monochrome badge so Android does not draw a generic glyph', async () => {
    const waits: Promise<unknown>[] = [];
    ctx.listeners.push!({ data: { json: () => ({ title: 'A' }) }, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    expect(ctx.showNotification.mock.calls[0]![1]).toMatchObject({ badge: '/icons/badge-96.png', lang: 'en' });
  });

  it('tells open windows a push arrived so the inbox can refresh', async () => {
    const postMessage = vi.fn();
    const c = setup([{ postMessage }]);
    const waits: Promise<unknown>[] = [];
    c.listeners.push!({ data: { json: () => ({ title: 'A' }) }, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    expect(postMessage).toHaveBeenCalledWith({ type: 'push' });
  });

  it('routes a click inside the open page when it confirms, with no full navigation', async () => {
    const navigate = vi.fn();
    const focus = vi.fn().mockResolvedValue(undefined);
    const postMessage = vi.fn((_msg: unknown, transfer?: unknown[]) => {
      (transfer![0] as MessagePort).postMessage('ok');
    });
    const c = setup([{ postMessage, navigate, focus }]);
    await click(c.listeners, '/set/s1');
    expect(postMessage).toHaveBeenCalledWith({ type: 'navigate', href: 'https://festie.us/set/s1' }, expect.anything());
    expect(navigate).not.toHaveBeenCalled();
    expect(focus).toHaveBeenCalled();
    expect(c.openWindow).not.toHaveBeenCalled();
  });

  it('falls back to a full navigation when the page cannot be messaged', async () => {
    const result = { focus: vi.fn().mockResolvedValue(undefined) };
    const postMessage = vi.fn(() => {
      throw new Error('gone');
    });
    const navigate = vi.fn().mockResolvedValue(result);
    const c = setup([{ postMessage, navigate }]);
    await click(c.listeners, '/set/s1');
    expect(navigate).toHaveBeenCalledWith('https://festie.us/set/s1');
  });

  it('falls back to a generic title when the payload is not JSON', async () => {
    const waits: Promise<unknown>[] = [];
    ctx.listeners.push!({
      data: {
        json: () => {
          throw new Error('bad');
        },
      },
      waitUntil: (p: Promise<unknown>) => waits.push(p),
    });
    await Promise.all(waits);
    expect(ctx.showNotification.mock.calls[0]![0]).toBe('Festie');
  });

  it('renotifies when the tag is set so a second reminder is not silent', async () => {
    const waits: Promise<unknown>[] = [];
    ctx.listeners.push!({
      data: { json: () => ({ title: 'A', tag: 'reminder-f1' }) },
      waitUntil: (p: Promise<unknown>) => waits.push(p),
    });
    await Promise.all(waits);
    expect(ctx.showNotification.mock.calls[0]![1]).toMatchObject({ renotify: true });
  });

  it('shows the generic notification for a JSON null payload', async () => {
    const waits: Promise<unknown>[] = [];
    ctx.listeners.push!({ data: { json: () => null }, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    expect(ctx.showNotification.mock.calls[0]![0]).toBe('Festie');
  });

  it('opens the deep link, without focusing, when an open window cannot navigate', async () => {
    const focus = vi.fn().mockResolvedValue(undefined);
    const navigate = vi.fn().mockRejectedValue(new Error('uncontrolled'));
    const c = setup([{ focus, navigate }]);
    await click(c.listeners, 'https://festie.us/set/s1');
    expect(c.openWindow).toHaveBeenCalledWith('https://festie.us/set/s1');
    expect(focus).not.toHaveBeenCalled();
  });

  it('opens the deep link when navigate resolves with no client', async () => {
    const navigate = vi.fn().mockResolvedValue(null);
    const c = setup([{ focus: vi.fn(), navigate }]);
    await click(c.listeners, '/set/s1');
    expect(c.openWindow).toHaveBeenCalledWith('https://festie.us/set/s1');
  });

  it('navigates the focused window, not just the first one', async () => {
    const hidden = { focus: vi.fn(), navigate: vi.fn(), visibilityState: 'hidden' };
    const focusedResult = { focus: vi.fn().mockResolvedValue(undefined) };
    const focused = { navigate: vi.fn().mockResolvedValue(focusedResult), focused: true, visibilityState: 'visible' };
    const c = setup([hidden, focused]);
    await click(c.listeners, 'https://festie.us/set/s1');
    expect(hidden.navigate).not.toHaveBeenCalled();
    expect(focused.navigate).toHaveBeenCalledWith('https://festie.us/set/s1');
    expect(focusedResult.focus).toHaveBeenCalled();
  });

  it('opens / for a cross-origin url', async () => {
    const close = await click(ctx.listeners, 'https://evil.example/x');
    expect(close).toHaveBeenCalled();
    expect(ctx.openWindow).toHaveBeenCalledWith('https://festie.us/');
  });

  it('navigates an open client, then focuses the window it returns', async () => {
    const result = { focus: vi.fn().mockResolvedValue(undefined) };
    const navigate = vi.fn().mockResolvedValue(result);
    const c = setup([{ navigate }]);
    await click(c.listeners, 'https://festie.us/set/s1');
    expect(navigate).toHaveBeenCalledWith('https://festie.us/set/s1');
    expect(result.focus).toHaveBeenCalled();
    expect(c.openWindow).not.toHaveBeenCalled();
  });

  it('opens a window when no client is open', async () => {
    await click(ctx.listeners, '/picks');
    expect(ctx.openWindow).toHaveBeenCalledWith('https://festie.us/picks');
  });
});
