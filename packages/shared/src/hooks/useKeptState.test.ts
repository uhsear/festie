// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useKeptState } from './useKeptState';

const mount = (key: string, initial = '') => renderHook(() => useKeptState(key, () => initial));

describe('useKeptState', () => {
  it('keeps the value across an unmount', () => {
    const first = mount('kept');
    act(() => first.result.current[1]('Dinner'));
    first.unmount();
    expect(mount('kept').result.current[0]).toBe('Dinner');
  });

  it('lets a setter from an unmounted instance reach the one on screen', () => {
    const first = mount('late');
    const [, setFromFirst] = first.result.current;
    first.unmount();
    const second = mount('late');
    act(() => setFromFirst((value) => `${value}Taxi`));
    expect(second.result.current[0]).toBe('Taxi');
  });

  it('keeps one value per key and follows a changed key', () => {
    const view = renderHook(({ key }) => useKeptState(key, () => key), { initialProps: { key: 'crew-a' } });
    act(() => view.result.current[1]('typed in a'));
    view.rerender({ key: 'crew-b' });
    expect(view.result.current[0]).toBe('crew-b');
    view.rerender({ key: 'crew-a' });
    expect(view.result.current[0]).toBe('typed in a');
  });
});
