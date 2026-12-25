import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const capture = vi.hoisted(() => vi.fn().mockResolvedValue('downloaded'));
vi.mock('../../lib/shareImage', () => ({ captureAndShareImage: capture }));
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn() }) }));

import { useGridExport } from './useGridExport';

describe('useGridExport', () => {
  afterEach(() => {
    document.body.style.backgroundColor = '';
  });

  it('fills the gaps with the ground on screen, so a light grid has no dark holes', async () => {
    document.body.style.backgroundColor = 'rgb(244, 244, 247)';
    const { result } = renderHook(() => useGridExport({ current: document.createElement('div') }, 0, 'Friday'));
    await act(() => result.current.exportGrid());
    expect(capture).toHaveBeenCalledWith(expect.any(HTMLElement), expect.objectContaining({ backgroundColor: 'rgb(244, 244, 247)' }));
  });
});
