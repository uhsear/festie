// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useCallback, useEffect, useState } from 'react';
import { OFFLINE_MAP_COPY } from '@festie/shared/constants';
import type { FestivalMapConfig } from '@festie/shared/types';
import { hasOfflineBasemap } from '@festie/shared/utils';
import {
  basemapCacheInfo,
  basemapDisplaySize,
  basemapProgress,
  basemapSupported,
  ensureBasemapCached,
  subscribeBasemapCache,
} from '../../../lib/basemapCache';
import { useToast } from '../../../lib/toastContext';

interface SavedMap {
  url: string;
  cached: boolean;
  bytes: number | null;
}

/** Whether the festival's map is saved on this device, and the way to save it. */
export function useSavedMap(mapConfig: FestivalMapConfig | null | undefined) {
  const { toast } = useToast();
  const url = hasOfflineBasemap(mapConfig) && basemapSupported() ? mapConfig.offlineBasemap.pmtilesUrl : null;
  const [state, setState] = useState<SavedMap | null>(null);
  const [saving, setSaving] = useState(false);
  const known = state?.url === url ? state : null;

  useEffect(() => {
    if (!url) return;
    let live = true;
    const read = async () => {
      const running = basemapProgress(url) !== null;
      if (live) setSaving(running);
      if (running) return;
      const { cached } = await basemapCacheInfo(url);
      const bytes = cached ? null : await basemapDisplaySize(url);
      if (live) setState({ url, cached, bytes });
    };
    void read();
    const unsubscribe = subscribeBasemapCache(() => void read());
    return () => {
      live = false;
      unsubscribe();
    };
  }, [url]);

  const save = useCallback(async () => {
    if (!url) return;
    toast(OFFLINE_MAP_COPY.saving, 'info');
    const result = await ensureBasemapCached(url);
    if (result.ok) toast(OFFLINE_MAP_COPY.saved, 'success');
    else if (result.reason === 'network') toast(OFFLINE_MAP_COPY.downloadFailed, 'error', 5000);
    else if (result.bytes === null) toast(OFFLINE_MAP_COPY.notEnoughSpaceUnknownSize, 'error', 5000);
    else toast(OFFLINE_MAP_COPY.notEnoughSpace(result.bytes, result.freeBytes ?? null), 'error', 5000);
  }, [url, toast]);

  return { saved: !!known?.cached, offer: known && !known.cached && !saving ? { bytes: known.bytes } : null, save };
}
