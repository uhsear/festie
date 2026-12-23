import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { STAGE_COLOR_FALLBACK } from '@festie/shared/utils';
import { useStageColor } from './useStageColor';

const raw = (id: string): string => (id === 'main' ? '#ff3366' : STAGE_COLOR_FALLBACK);

describe('useStageColor', () => {
  it('keeps a real stage colour and maps the shared fallback to the muted CSS variable', () => {
    const { result } = renderHook(() => useStageColor(raw));
    expect(result.current('main')).toBe('#ff3366');
    expect(result.current('unknown')).toBe('var(--color-text-muted)');
  });

  it('returns a stable function while the raw getter is the same', () => {
    const { result, rerender } = renderHook(({ get }) => useStageColor(get), { initialProps: { get: raw } });
    const first = result.current;
    rerender({ get: raw });
    expect(result.current).toBe(first);
    rerender({ get: () => '#000' });
    expect(result.current).not.toBe(first);
    expect(result.current('main')).toBe('#000');
  });
});
