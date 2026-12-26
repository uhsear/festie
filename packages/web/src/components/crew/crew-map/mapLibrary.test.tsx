// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadMapLibre } from './mapLibrary';

const gl = vi.hoisted(() => ({
  Map: vi.fn(), Marker: vi.fn(), AttributionControl: vi.fn(), addProtocol: vi.fn(), setWorkerUrl: vi.fn(), setWorkerCount: vi.fn(),
}));
const pmtiles = vi.hoisted(() => vi.fn());
vi.mock('maplibre-gl', () => gl);
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));
vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url', () => ({ default: 'worker-url' }));
vi.mock('pmtiles', () => pmtiles());

beforeEach(() => vi.clearAllMocks());

describe('loadMapLibre', () => {
  it('starts one worker from our own file, so Safari opens the map offline', async () => {
    await loadMapLibre(false);
    expect(gl.setWorkerUrl).toHaveBeenCalledWith('worker-url');
    expect(gl.setWorkerCount).toHaveBeenCalledWith(1);
    expect(gl.addProtocol).not.toHaveBeenCalled();
  });

  it('reads saved maps: a failed load is tried again, and two maps at once register one time', async () => {
    pmtiles.mockImplementation(() => {
      throw new Error('chunk load failed');
    });
    await expect(loadMapLibre(true)).rejects.toThrow();
    pmtiles.mockReturnValue({ Protocol: class { tile = vi.fn(); } });
    await Promise.all([loadMapLibre(true), loadMapLibre(true)]);
    expect(gl.addProtocol).toHaveBeenCalledTimes(1);
    expect(gl.addProtocol).toHaveBeenCalledWith('pmtiles', expect.anything());
  });
});
