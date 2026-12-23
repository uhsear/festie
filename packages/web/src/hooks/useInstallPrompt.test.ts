import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useInstallPrompt } from './useInstallPrompt';

beforeEach(() => {
  window.__festieInstallPrompt = null;
});

describe('useInstallPrompt', () => {
  it('starts unavailable when no prompt was captured', () => {
    const { result } = renderHook(() => useInstallPrompt());
    expect(result.current[0]).toBe(false);
  });

  it('starts available when a prompt was already captured', () => {
    window.__festieInstallPrompt = new Event('beforeinstallprompt') as BeforeInstallPromptEvent;
    const { result } = renderHook(() => useInstallPrompt());
    expect(result.current[0]).toBe(true);
  });

  it('captures the event, prevents default, flips availability and calls onCapture', () => {
    const onCapture = vi.fn();
    const { result } = renderHook(() => useInstallPrompt(onCapture));
    const evt = new Event('beforeinstallprompt', { cancelable: true });
    act(() => {
      window.dispatchEvent(evt);
    });
    expect(evt.defaultPrevented).toBe(true);
    expect(window.__festieInstallPrompt).toBe(evt);
    expect(result.current[0]).toBe(true);
    expect(onCapture).toHaveBeenCalledTimes(1);
  });

  function capture(prompt: () => Promise<void>, outcome: 'accepted' | 'dismissed' = 'accepted') {
    const evt = Object.assign(new Event('beforeinstallprompt'), { prompt, userChoice: Promise.resolve({ outcome }) });
    act(() => {
      window.dispatchEvent(evt);
    });
  }

  it.each(['accepted', 'dismissed'] as const)('resolves to %s and clears the prompt', async (outcome) => {
    const prompt = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useInstallPrompt());
    capture(prompt, outcome);
    expect(await act(() => result.current[1]())).toBe(outcome);
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(window.__festieInstallPrompt).toBeNull();
    expect(result.current[0]).toBe(false);
  });

  it('resolves to null and clears the prompt when prompt() rejects', async () => {
    const { result } = renderHook(() => useInstallPrompt());
    capture(vi.fn().mockRejectedValue(new Error('already used')));
    expect(await act(() => result.current[1]())).toBeNull();
    expect(window.__festieInstallPrompt).toBeNull();
    expect(result.current[0]).toBe(false);
  });

  it('resolves to null and clears availability when another button used the prompt', async () => {
    const prompt = vi.fn();
    const { result } = renderHook(() => useInstallPrompt());
    capture(prompt);
    window.__festieInstallPrompt = null;
    expect(await act(() => result.current[1]())).toBeNull();
    expect(prompt).not.toHaveBeenCalled();
    expect(result.current[0]).toBe(false);
  });

  it('stops listening on unmount', () => {
    const { unmount } = renderHook(() => useInstallPrompt());
    unmount();
    const evt = new Event('beforeinstallprompt', { cancelable: true });
    window.dispatchEvent(evt);
    expect(evt.defaultPrevented).toBe(false);
  });
});
