import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ToastProvider, useToast, capToasts, type Toast } from './toastContext';

const wrapper = ({ children }: { children: ReactNode }) => <ToastProvider>{children}</ToastProvider>;

describe('toast timing', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('defaults error and warning toasts to 5 s and others to 3 s', () => {
    const { result } = renderHook(() => useToast(), { wrapper });
    act(() => {
      result.current.toast('bad', 'error');
      result.current.toast('ok', 'success');
    });
    expect(result.current.toasts.map((t) => t.duration)).toEqual([5000, 3000]);
  });

  it('keeps a toast alive while hover and focus overlap, then removes it after the remaining time', () => {
    const { result } = renderHook(() => useToast(), { wrapper });
    act(() => result.current.toast('hi', 'success', 3000));
    const id = result.current.toasts[0]!.id;
    act(() => { vi.advanceTimersByTime(1000); result.current.pauseToast(id, 'hover'); });
    act(() => { vi.advanceTimersByTime(500); result.current.pauseToast(id, 'focus'); });
    act(() => { result.current.resumeToast(id, 'hover'); vi.advanceTimersByTime(10000); });
    expect(result.current.toasts).toHaveLength(1);
    act(() => { result.current.resumeToast(id, 'focus'); vi.advanceTimersByTime(1999); });
    expect(result.current.toasts[0]!.leaving).toBeUndefined();
    act(() => { vi.advanceTimersByTime(1 + 120); });
    expect(result.current.toasts).toHaveLength(0);
  });
});

describe('capToasts', () => {
  const plain = (id: string): Toast => ({ id, message: id, type: 'info' });
  const undo = (id: string): Toast => ({ ...plain(id), onUndo: () => {} });

  it('evicts the oldest toast beyond three', () => {
    const { list, evicted } = capToasts([plain('a'), plain('b'), plain('c')], plain('d'));
    expect(list.map((t) => t.id)).toEqual(['b', 'c', 'd']);
    expect(evicted).toEqual(['a']);
  });

  it('keeps an unexpired undo toast and evicts a plain one instead', () => {
    const { list, evicted } = capToasts([undo('u'), plain('b'), plain('c')], plain('d'));
    expect(list.map((t) => t.id)).toEqual(['u', 'c', 'd']);
    expect(evicted).toEqual(['b']);
  });

  it('lets undo toasts exceed the cap rather than strand a pending action', () => {
    const { list, evicted } = capToasts([undo('a'), undo('b'), undo('c')], undo('d'));
    expect(list).toHaveLength(4);
    expect(evicted).toEqual([]);
  });
});
