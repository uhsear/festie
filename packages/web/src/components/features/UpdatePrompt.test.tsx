import { render, screen, fireEvent, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import UpdatePrompt from './UpdatePrompt';
import { watchLeaving } from '../../lib/pageLeaving';

const originalLocation = window.location;
const reload = vi.fn();

function stubServiceWorker(controller: unknown) {
  const sw = Object.assign(new EventTarget(), {
    controller,
    ready: new Promise(() => {}),
  });
  Object.defineProperty(navigator, 'serviceWorker', { value: sw, configurable: true });
  return sw;
}

beforeEach(() => {
  reload.mockClear();
  Object.defineProperty(window, 'location', {
    value: { ...originalLocation, reload },
    configurable: true,
  });
});

afterEach(() => {
  Object.defineProperty(window, 'location', { value: originalLocation, configurable: true });
});

describe('UpdatePrompt', () => {
  it('shows the bar on controllerchange without reloading', () => {
    const sw = stubServiceWorker({});
    render(<UpdatePrompt />);
    act(() => {
      sw.dispatchEvent(new Event('controllerchange'));
    });
    expect(screen.getByRole('status').textContent).toContain('A new version of Festie is ready.');
    expect(reload).not.toHaveBeenCalled();
  });

  it('publishes the bar height so toasts stack above it, and clears it on dismiss', () => {
    const sw = stubServiceWorker({});
    render(<UpdatePrompt />);
    act(() => {
      sw.dispatchEvent(new Event('controllerchange'));
    });
    expect(document.documentElement.style.getPropertyValue('--update-bar-h')).toBe('8px');
    fireEvent.click(screen.getByText('Later'));
    expect(document.documentElement.style.getPropertyValue('--update-bar-h')).toBe('');
  });

  it('ignores controllerchange when there was no initial controller', () => {
    const sw = stubServiceWorker(null);
    render(<UpdatePrompt />);
    act(() => {
      sw.dispatchEvent(new Event('controllerchange'));
    });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('treats the second controllerchange of a first visit as an update', () => {
    const sw = stubServiceWorker(null);
    render(<UpdatePrompt />);
    act(() => {
      sw.dispatchEvent(new Event('controllerchange'));
    });
    act(() => {
      sw.dispatchEvent(new Event('controllerchange'));
    });
    expect(screen.getByRole('status').textContent).toContain('A new version of Festie is ready.');
  });

  it('Reload reloads and Later hides the bar', () => {
    const sw = stubServiceWorker({});
    render(<UpdatePrompt />);
    act(() => {
      sw.dispatchEvent(new Event('controllerchange'));
    });
    fireEvent.click(screen.getByText('Reload'));
    expect(reload).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('Later'));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('marks its region with data-update only while the bar shows, so the shell counts it as one of two notices', () => {
    const sw = stubServiceWorker({});
    render(<UpdatePrompt />);
    expect(screen.getByRole('status')).not.toHaveAttribute('data-update');
    act(() => {
      sw.dispatchEvent(new Event('controllerchange'));
    });
    expect(screen.getByRole('status')).toHaveAttribute('data-update');
    fireEvent.click(screen.getByText('Later'));
    expect(screen.getByRole('status')).not.toHaveAttribute('data-update');
  });

  it('reloads on vite:preloadError only after an update', () => {
    const sw = stubServiceWorker({});
    render(<UpdatePrompt />);
    const before = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(before);
    expect(reload).not.toHaveBeenCalled();
    expect(before.defaultPrevented).toBe(false);

    act(() => {
      sw.dispatchEvent(new Event('controllerchange'));
    });
    const after = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(after);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(after.defaultPrevented).toBe(true);
  });

  // Firefox fails a preload that a starting navigation cancels; reloading then would abort that navigation.
  it('holds the vite:preloadError reload while a watched chunk load saw a navigation, until the page stayed', async () => {
    vi.useFakeTimers();
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const sw = stubServiceWorker({});
    const { unmount } = render(<UpdatePrompt />);
    act(() => {
      sw.dispatchEvent(new Event('controllerchange'));
    });
    // UpdatePrompt itself never listens for beforeunload; only a watched load does.
    expect(add.mock.calls.some((call) => (call[0] as string) === 'beforeunload')).toBe(false);

    const routeLoad = watchLeaving();
    window.dispatchEvent(new Event('beforeunload'));
    const event = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(event);
    routeLoad.stop();
    await act(async () => {});
    expect(event.defaultPrevented).toBe(true);
    expect(reload).not.toHaveBeenCalled();

    window.dispatchEvent(new Event('pageshow'));
    await act(async () => {});
    expect(reload).toHaveBeenCalledTimes(1);
    unmount();
    for (const type of ['pointerdown', 'keydown', 'pageshow', 'beforeunload']) {
      expect(remove.mock.calls.some(([t]) => t === type)).toBe(true);
    }
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
    add.mockRestore();
    remove.mockRestore();
  });

  it('reloads on vite:preloadError at once when a navigation started outside any watched load', () => {
    const sw = stubServiceWorker({});
    render(<UpdatePrompt />);
    act(() => {
      sw.dispatchEvent(new Event('controllerchange'));
    });
    window.dispatchEvent(new Event('beforeunload'));
    window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  describe('update polling', () => {
    const update = vi.fn().mockResolvedValue(undefined);
    const setVisibility = (state: 'visible' | 'hidden') =>
      Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });

    beforeEach(() => {
      update.mockClear();
      vi.useFakeTimers();
      const sw = Object.assign(new EventTarget(), { controller: {}, ready: Promise.resolve({ update }) });
      Object.defineProperty(navigator, 'serviceWorker', { value: sw, configurable: true });
    });

    afterEach(() => {
      vi.useRealTimers();
      setVisibility('visible');
    });

    it('checks now and every 60 s while the tab is visible', async () => {
      setVisibility('visible');
      render(<UpdatePrompt />);
      await vi.advanceTimersByTimeAsync(0);
      expect(update).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(update).toHaveBeenCalledTimes(3);
    });

    it('skips the poll while the tab is hidden and checks once when it becomes visible', async () => {
      setVisibility('hidden');
      render(<UpdatePrompt />);
      await vi.advanceTimersByTimeAsync(180_000);
      expect(vi.getTimerCount()).toBe(0);
      expect(update).not.toHaveBeenCalled();
      setVisibility('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(0);
      expect(update).toHaveBeenCalledTimes(1);
    });

    it('stops polling and listening after unmount', async () => {
      setVisibility('visible');
      const { unmount } = render(<UpdatePrompt />);
      await vi.advanceTimersByTimeAsync(0);
      unmount();
      update.mockClear();
      await vi.advanceTimersByTimeAsync(120_000);
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(0);
      expect(update).not.toHaveBeenCalled();
    });
  });
});
