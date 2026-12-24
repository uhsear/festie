import type { MouseEvent } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useAnswerFirst } from './useAnswerFirst';

type Tab = 'a' | 'b' | 'c';
const setup = (current: Tab | null = 'a') => renderHook(({ value }) => useAnswerFirst<Tab>(value), { initialProps: { value: current } });
const click = (extra: Partial<MouseEvent> = {}) => ({ button: 0, preventDefault: vi.fn(), ...extra }) as unknown as MouseEvent;

describe('useAnswerFirst', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  /** One frame and the timeout behind it, but not the give-up timer. */
  const nextFrame = () => act(() => vi.advanceTimersByTimeAsync(20));

  it('shows the pressed key before the work runs, and keeps it until the real value arrives', async () => {
    const { result, rerender } = setup();
    const run = vi.fn();
    act(() => result.current.answer('b', run));
    expect(result.current.shown).toBe('b');
    expect(run).not.toHaveBeenCalled();
    await nextFrame();
    expect(run).toHaveBeenCalledOnce();
    expect(result.current.shown).toBe('b');
    rerender({ value: 'b' });
    rerender({ value: 'c' });
    expect(result.current.shown).toBe('c');
  });

  it('runs only the last of two quick presses, also when the first frame has already passed', async () => {
    const { result } = setup();
    const first = vi.fn();
    const last = vi.fn();
    act(() => result.current.answer('b', first));
    act(() => vi.advanceTimersToNextFrame());
    act(() => result.current.answer('c', last));
    await nextFrame();
    expect(first).not.toHaveBeenCalled();
    expect(last).toHaveBeenCalledOnce();
    expect(result.current.shown).toBe('c');
  });

  it('runs at once for the current key and drops a waiting press', async () => {
    const { result } = setup();
    const waiting = vi.fn();
    const run = vi.fn();
    act(() => result.current.answer('b', waiting));
    act(() => result.current.answer('a', run));
    expect(run).toHaveBeenCalledOnce();
    expect(result.current.shown).toBe('a');
    await nextFrame();
    expect(waiting).not.toHaveBeenCalled();
  });

  it('runs at once while the page is hidden, because no frame would come', () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const { result } = setup();
    const run = vi.fn();
    act(() => result.current.answer('b', run));
    expect(run).toHaveBeenCalledOnce();
  });

  it('clears when the navigation settles somewhere else, for example on the sign-in page', async () => {
    const { result } = setup();
    let land = () => {};
    act(() => result.current.answer('b', () => new Promise<void>((resolve) => { land = resolve; })));
    await nextFrame();
    expect(result.current.shown).toBe('b');
    await act(async () => land());
    expect(result.current.shown).toBe('a');
  });

  it('clears when a navigation never lands', async () => {
    const { result } = setup();
    act(() => result.current.answer('b', () => new Promise<void>(() => {})));
    await act(() => vi.advanceTimersByTimeAsync(1100));
    expect(result.current.shown).toBe('a');
  });

  it('clears when the work throws', () => {
    const { result } = setup();
    act(() =>
      result.current.answer('b', () => {
        throw new Error('boom');
      }),
    );
    act(() => expect(() => vi.advanceTimersByTime(20)).toThrow('boom'));
    expect(result.current.shown).toBe('a');
  });

  it('drops a waiting press on unmount', async () => {
    const { result, unmount } = setup();
    const run = vi.fn();
    act(() => result.current.answer('b', run));
    unmount();
    await nextFrame();
    expect(run).not.toHaveBeenCalled();
  });

  it.each([{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }])('leaves a link click with %o to the browser', async (extra) => {
    const { result } = setup();
    const go = vi.fn();
    const event = click(extra);
    act(() => result.current.answerLink(event, 'b', go));
    await nextFrame();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    expect(result.current.shown).toBe('a');
  });

  it('takes over a plain link click, and leaves the current tab to the link', async () => {
    const { result } = setup();
    const go = vi.fn();
    const same = click();
    act(() => result.current.answerLink(same, 'a', go));
    expect(same.preventDefault).not.toHaveBeenCalled();
    const other = click();
    act(() => result.current.answerLink(other, 'b', go));
    expect(other.preventDefault).toHaveBeenCalledOnce();
    await nextFrame();
    expect(go).toHaveBeenCalledOnce();
  });
});
