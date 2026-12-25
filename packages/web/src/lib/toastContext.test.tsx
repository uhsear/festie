import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, renderHook } from '@testing-library/react';
import { memo, type ReactNode } from 'react';
import { ToastProvider, useToast, useToasts } from './toastContext';

const wrapper = ({ children }: { children: ReactNode }) => <ToastProvider>{children}</ToastProvider>;
const useToastWithList = () => ({ ...useToast(), toasts: useToasts() });

describe('toast timing', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('defaults error and warning toasts to 5 s and others to 3 s', () => {
    const { result } = renderHook(() => useToastWithList(), { wrapper });
    act(() => {
      result.current.toast('bad', 'error');
      result.current.toast('ok', 'success');
    });
    expect(result.current.toasts.map((t) => t.duration)).toEqual([5000, 3000]);
  });

  it('keeps a toast with duration 0 until removeToast gets the id that toast returned', () => {
    const { result } = renderHook(() => useToastWithList(), { wrapper });
    let id: string | void;
    act(() => { id = result.current.toast('stay', 'warning', 0); });
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(result.current.toasts).toHaveLength(1);
    act(() => { result.current.removeToast(id as string); vi.advanceTimersByTime(160); });
    expect(result.current.toasts).toHaveLength(0);
  });

  it('keeps a toast alive while hover and focus overlap, then removes it after the remaining time', () => {
    const { result } = renderHook(() => useToastWithList(), { wrapper });
    act(() => result.current.toast('hi', 'success', 3000));
    const id = result.current.toasts[0]!.id;
    act(() => { vi.advanceTimersByTime(1000); result.current.pauseToast(id, 'hover'); });
    act(() => { vi.advanceTimersByTime(500); result.current.pauseToast(id, 'focus'); });
    act(() => { result.current.resumeToast(id, 'hover'); vi.advanceTimersByTime(10000); });
    expect(result.current.toasts).toHaveLength(1);
    act(() => { result.current.resumeToast(id, 'focus'); vi.advanceTimersByTime(1999); });
    expect(result.current.toasts[0]!.leaving).toBeUndefined();
    act(() => { vi.advanceTimersByTime(1 + 160); });
    expect(result.current.toasts).toHaveLength(0);
  });
});

describe('useToast', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('does not re-render its callers over a toast lifecycle', () => {
    let renders = 0;
    let raise = () => {};
    function Caller() {
      const { toast } = useToast();
      renders++;
      raise = () => toast('hi', 'success', 1000);
      return null;
    }
    const MemoCaller = memo(Caller);
    render(<ToastProvider><MemoCaller /></ToastProvider>);
    const before = renders;
    act(() => raise());
    act(() => { vi.advanceTimersByTime(1000); });
    act(() => { vi.advanceTimersByTime(160); });
    expect(renders - before).toBe(0);
  });
});
