// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { FestivalMapConfig } from '@festie/shared/types';
import { useSavedMap } from './useSavedMap';

const toast = vi.hoisted(() => vi.fn());
const ensure = vi.hoisted(() => vi.fn());
vi.mock('../../../lib/toastContext', () => ({ useToast: () => ({ toast }) }));
vi.mock('../../../lib/basemapCache', () => ({
  basemapSupported: () => true,
  basemapProgress: () => null,
  basemapCacheInfo: async () => ({ cached: false, syncedAt: null }),
  basemapDisplaySize: async () => 5_000_000,
  subscribeBasemapCache: () => () => {},
  ensureBasemapCached: ensure,
}));

const mapConfig = { version: 1, offlineBasemap: { pmtilesUrl: 'https://example.test/map.pmtiles' } } as FestivalMapConfig;

beforeEach(() => vi.clearAllMocks());

it.each([
  [{ ok: true }, 'success', 'Map saved. It works with no signal.'],
  [{ ok: false, reason: 'network', bytes: 5_000_000 }, 'error', "Couldn't save the map. Check your connection and try again."],
  [{ ok: false, reason: 'quota', bytes: null }, 'error', expect.stringMatching(/space/i)],
  [{ ok: false, reason: 'quota', bytes: 5_000_000, freeBytes: 1_000_000 }, 'error', expect.stringMatching(/space|free/i)],
])('says how "Save the map" ended: %o', async (result, tone, words) => {
  ensure.mockResolvedValue(result);
  const { result: hook } = renderHook(() => useSavedMap(mapConfig));
  await waitFor(() => expect(hook.current.offer).toEqual({ bytes: 5_000_000 }));
  await act(() => hook.current.save());
  expect(toast).toHaveBeenCalledTimes(2);
  expect(toast.mock.lastCall!.slice(0, 2)).toEqual([words, tone]);
});
