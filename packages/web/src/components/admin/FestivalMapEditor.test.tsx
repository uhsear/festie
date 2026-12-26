import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MAP_CONFLICT_COPY } from '@festie/shared/utils';

const get = vi.fn();
const put = vi.fn();
const uploadSiteplanImage = vi.fn();
const CLICK = { latitude: 28.6, longitude: -81.4 };
const toast = vi.hoisted(() => vi.fn());

vi.mock('@festie/shared/services/api', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  api: { get: (...a: unknown[]) => get(...a), put: (...a: unknown[]) => put(...a) },
}));
vi.mock('@festie/shared/services', () => ({
  uploadSiteplanImage: (...a: unknown[]) => uploadSiteplanImage(...a),
}));
// The unsaved-changes guard only needs an idle router blocker here.
vi.mock('@tanstack/react-router', () => ({ useBlocker: () => ({ status: 'idle' }) }));
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast, toastError: vi.fn() }) }));
vi.mock('../crew/crew-map/PlainMap', () => ({
  default: ({ onMapClick }: { onMapClick?: (c: { latitude: number; longitude: number }) => void }) => (
    <button type="button" onClick={() => onMapClick?.(CLICK)}>
      stub map
    </button>
  ),
}));

import { ApiClientError } from '@festie/shared/services/api';
import FestivalMapEditor from './FestivalMapEditor';

const water = {
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [-81.3, 28.5] },
  properties: { id: 'am1', amenityType: 'water', label: 'Water' },
};

function festival(overrides: Record<string, unknown> = {}) {
  return {
    id: 'f1',
    name: 'Fest',
    location: 'Orlando',
    updatedAt: '2026-11-01T00:00:00Z',
    latitude: null,
    longitude: null,
    stages: [{ id: 'st1', name: 'Main', color: '#fff', latitude: null, longitude: null }],
    mapConfig: { version: 1, amenities: { type: 'FeatureCollection', features: [water] } },
    ...overrides,
  };
}

async function renderEditor(props: Partial<React.ComponentProps<typeof FestivalMapEditor>> = {}) {
  render(<FestivalMapEditor festivalId="f1" onClose={() => {}} {...props} />);
  await screen.findByText('Venue');
}

type SavedPayload = {
  stages: Array<{ latitude: number | null; longitude: number | null }>;
  latitude?: number;
  longitude?: number;
  mapConfig: {
    amenities: { features: Array<{ geometry: { coordinates: number[] }; properties: { label: string } }> };
  };
};

function savedPayload() {
  return put.mock.calls[0]![1] as SavedPayload;
}

describe('FestivalMapEditor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    get.mockResolvedValue(festival());
    put.mockResolvedValue(undefined);
  });

  it('sends a pasted venue on save', async () => {
    await renderEditor();
    fireEvent.change(screen.getByLabelText('Venue coordinates'), { target: { value: '28.53834, -81.37923' } });
    fireEvent.click(screen.getByText('Use'));
    expect(screen.getByText('The map and weather use 28.53834, -81.37923.')).toBeTruthy();
    fireEvent.click(screen.getByText('Save map'));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(savedPayload().latitude).toBe(28.53834);
    expect(savedPayload().longitude).toBe(-81.37923);
  });

  it('shows the paste error for text that is not coordinates', async () => {
    await renderEditor();
    fireEvent.change(screen.getByLabelText('Venue coordinates'), { target: { value: 'Orlando' } });
    fireEvent.click(screen.getByText('Use'));
    expect(screen.getByText('Use latitude, longitude. For example: 28.53834, -81.37923')).toBeTruthy();
  });

  it('pins a stage from typed coordinates and rejects bad text', async () => {
    await renderEditor();
    const input = screen.getByLabelText('Main coordinates');
    fireEvent.change(input, { target: { value: 'Orlando' } });
    fireEvent.click(screen.getByText('Apply'));
    expect(screen.getByText('Use latitude, longitude. For example: 28.53834, -81.37923')).toBeTruthy();
    fireEvent.change(input, { target: { value: '28.5, -81.3' } });
    expect(screen.queryByText('Use latitude, longitude. For example: 28.53834, -81.37923')).toBeNull();
    fireEvent.click(screen.getByText('Apply'));
    expect(screen.getByText('28.50000, -81.30000')).toBeTruthy();
    fireEvent.click(screen.getByText('Save map'));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(savedPayload().stages[0]).toMatchObject({ latitude: 28.5, longitude: -81.3 });
  });

  describe('a point far from the venue', () => {
    const typeInto = (label: string, value: string, apply: RegExp | string) => {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: apply }));
    };
    beforeEach(() => get.mockResolvedValue(festival({ latitude: 28.5383, longitude: -81.3792 })));

    it('warns about swapped stage coordinates, and moves the pin only when the person presses Swap', async () => {
      await renderEditor();
      expect(screen.queryByRole('alert')).toBeNull();
      typeInto('Main coordinates', '-81.3780, 28.5375', 'Use these coordinates for Main');
      expect(screen.getByRole('alert')).toHaveTextContent(/^This point is \d+ (km|mi) from the venue\. Latitude and longitude look swapped\./);
      expect(screen.getByText('-81.37800, 28.53750')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Swap to 28.53750, -81.37800' }));
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByText('28.53750, -81.37800')).toBeTruthy();
      fireEvent.click(screen.getByText('Save map'));
      await waitFor(() => expect(put).toHaveBeenCalled());
      expect(savedPayload().stages[0]).toMatchObject({ latitude: 28.5375, longitude: -81.378 });
    });

    it('moves the focus to the coordinates of the point after Swap, because the button goes away', async () => {
      await renderEditor();
      const swap = (name: string) => {
        const button = screen.getByRole('button', { name });
        button.focus();
        fireEvent.click(button);
        expect(screen.queryByRole('button', { name })).toBeNull();
      };
      typeInto('Main coordinates', '-81.3780, 28.5375', 'Use these coordinates for Main');
      swap('Swap to 28.53750, -81.37800');
      expect(screen.getByLabelText('Main coordinates')).toHaveFocus();

      typeInto('Venue coordinates', '-81.3792, 28.5383', 'Use');
      swap('Swap to 28.53830, -81.37920');
      expect(screen.getByLabelText('Venue coordinates')).toHaveFocus();

      fireEvent.click(screen.getByRole('button', { name: 'Draw a zone' }));
      typeInto('Add point by coordinates', '-81.31, 28.51', 'Add point by coordinates: use these coordinates');
      swap('Swap to 28.51000, -81.31000');
      expect(screen.getByLabelText('Add point by coordinates')).toHaveFocus();
      fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]!);

      // An amenity shows its coordinates field only while it is being moved. Else the focus goes to Move, which opens it.
      fireEvent.click(screen.getByRole('button', { name: 'Move Water' }));
      typeInto('Move Water by coordinates', '-81.3, 28.5', 'Move Water by coordinates: use these coordinates');
      fireEvent.click(screen.getByRole('button', { name: 'Move Water' }));
      swap('Swap to 28.50000, -81.30000');
      expect(screen.getByLabelText('Move Water by coordinates')).toHaveFocus();
      typeInto('Move Water by coordinates', '-81.3, 28.5', 'Move Water by coordinates: use these coordinates');
      swap('Swap to 28.50000, -81.30000');
      expect(screen.getByRole('button', { name: 'Move Water' })).toHaveFocus();
    });

    it('warns about a stored point too, and still lets the person save', async () => {
      get.mockResolvedValue(
        festival({ latitude: 28.5383, longitude: -81.3792, stages: [{ id: 'st1', name: 'Main', color: '#fff', latitude: 48.85, longitude: 2.35 }] }),
      );
      await renderEditor();
      expect(screen.getByRole('alert')).toHaveTextContent('Move it, or check its coordinates.');
      expect(screen.queryByRole('button', { name: /^Swap to/ })).toBeNull();
      fireEvent.click(screen.getByText('Save map'));
      await waitFor(() => expect(put).toHaveBeenCalled());
      expect(savedPayload().stages[0]).toMatchObject({ latitude: 48.85, longitude: 2.35 });
    });

    it('swaps the venue, an amenity and a zone point the same way', async () => {
      await renderEditor();
      typeInto('Venue coordinates', '-81.3792, 28.5383', 'Use');
      expect(screen.getAllByRole('alert')).toHaveLength(2); // the venue, and the amenity that is now far from it
      fireEvent.click(screen.getByRole('button', { name: 'Swap to 28.53830, -81.37920' }));
      expect(screen.queryByRole('alert')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Move Water' }));
      typeInto('Move Water by coordinates', '-81.3, 28.5', 'Move Water by coordinates: use these coordinates');
      fireEvent.click(screen.getByRole('button', { name: 'Swap to 28.50000, -81.30000' }));
      expect(screen.queryByRole('alert')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Draw a zone' }));
      typeInto('Add point by coordinates', '-81.31, 28.51', 'Add point by coordinates: use these coordinates');
      fireEvent.click(screen.getByRole('button', { name: 'Swap to 28.51000, -81.31000' }));
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByText('1 point')).toBeTruthy(); // still drawing
      fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]!);
      fireEvent.click(screen.getByText('Save map'));
      await waitFor(() => expect(put).toHaveBeenCalled());
      expect(savedPayload()).toMatchObject({ latitude: 28.5383, longitude: -81.3792 });
      expect(savedPayload().mapConfig.amenities.features[0]!.geometry.coordinates).toEqual([-81.3, 28.5]);
    });
  });

  it('stays on the map after a save and leaves with Done', async () => {
    const onClose = vi.fn();
    await renderEditor({ onClose });
    fireEvent.change(screen.getByLabelText('Venue coordinates'), { target: { value: '28.5, -81.3' } });
    fireEvent.click(screen.getByText('Use'));
    fireEvent.click(screen.getByText('Save map'));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  describe('when someone else saved the festival first', () => {
    const pinMain = () => {
      fireEvent.change(screen.getByLabelText('Main coordinates'), { target: { value: '28.5, -81.3' } });
      fireEvent.click(screen.getByText('Apply'));
    };
    beforeEach(() => {
      put.mockRejectedValueOnce(new ApiClientError('changed', 409, 'FESTIVAL_CHANGED'));
    });

    it('keeps the map edits on top of the newer festival, and the next save sends both', async () => {
      await renderEditor();
      pinMain();
      get.mockResolvedValue(
        festival({
          location: 'Tampa',
          updatedAt: '2026-11-02T00:00:00Z',
          stages: [
            { id: 'st1', name: 'Main 2', color: '#fff', latitude: null, longitude: null },
            { id: 'st2', name: 'New', color: '#000', latitude: null, longitude: null },
          ],
        }),
      );
      fireEvent.click(screen.getByText('Save map'));
      await waitFor(() => expect(toast).toHaveBeenCalledWith(MAP_CONFLICT_COPY.kept, 'info'));
      expect(screen.getByText('28.50000, -81.30000')).toBeTruthy();
      fireEvent.click(screen.getByText('Save map'));
      await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
      expect(put.mock.calls[1]![1]).toMatchObject({
        location: 'Tampa',
        expectedUpdatedAt: '2026-11-02T00:00:00Z',
        stages: [{ name: 'Main 2', latitude: 28.5, longitude: -81.3 }, { name: 'New', latitude: null }],
      });
    });

    it('asks before it replaces a pin the other person moved', async () => {
      await renderEditor();
      pinMain();
      get.mockResolvedValue(
        festival({ updatedAt: '2026-11-02T00:00:00Z', stages: [{ id: 'st1', name: 'Main', color: '#fff', latitude: 1, longitude: 2 }] }),
      );
      fireEvent.click(screen.getByText('Save map'));
      expect(await screen.findByText(/They also changed the pin of Main\./)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Keep my version' }));
      fireEvent.click(screen.getByText('Save map'));
      await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
      expect(put.mock.calls[1]![1]).toMatchObject({ expectedUpdatedAt: '2026-11-02T00:00:00Z', stages: [{ latitude: 28.5, longitude: -81.3 }] });
    });
  });

  describe('the version of the next save', () => {
    const SAVED_AT = '2026-11-02T00:00:00Z';
    const saveTwice = async () => {
      await renderEditor();
      fireEvent.click(screen.getByText('Save map'));
      await screen.findByText('Saved');
      fireEvent.click(screen.getByText('Save map'));
      await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
      return put.mock.calls[1]![1];
    };

    it('comes from the answer of the last one, so a refresh that fails does not make it stale', async () => {
      put.mockResolvedValue({ updatedAt: SAVED_AT });
      get.mockResolvedValueOnce(festival()).mockRejectedValue(new Error('down'));
      expect(await saveTwice()).toMatchObject({ expectedUpdatedAt: SAVED_AT });
      expect(toast).not.toHaveBeenCalledWith(expect.anything(), 'error');
    });

    it('stays the one this editor wrote when a teammate saved right after it, so their stage name is not undone', async () => {
      put.mockResolvedValue({ updatedAt: SAVED_AT });
      const theirs = festival({ updatedAt: '2026-11-03T00:00:00Z', stages: [{ id: 'st1', name: 'Main 2', color: '#fff', latitude: null, longitude: null }] });
      get.mockResolvedValueOnce(festival()).mockResolvedValue(theirs);
      expect(await saveTwice()).toMatchObject({ expectedUpdatedAt: SAVED_AT });
    });
  });

  it('names each stage location button by its stage', async () => {
    await renderEditor();
    expect(screen.getByRole('button', { name: 'Set Main location' })).toBeTruthy();
  });

  it('a save without a venue change sends neither key', async () => {
    await renderEditor();
    fireEvent.click(screen.getByText('Save map'));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect('latitude' in savedPayload()).toBe(false);
    expect('longitude' in savedPayload()).toBe(false);
  });

  it('commits an amenity rename on blur', async () => {
    await renderEditor();
    const input = screen.getByLabelText('Name of Water');
    fireEvent.change(input, { target: { value: 'North water' } });
    fireEvent.blur(input);
    fireEvent.click(screen.getByText('Save map'));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(savedPayload()!.mapConfig.amenities.features[0]!.properties.label).toBe('North water');
  });

  it('moves an amenity to the clicked point and keeps its name', async () => {
    await renderEditor();
    fireEvent.click(screen.getByText('Move'));
    expect(screen.getByText('Tap or click the map where Water should go')).toBeTruthy();
    fireEvent.click(await screen.findByText('stub map'));
    fireEvent.click(screen.getByText('Save map'));
    await waitFor(() => expect(put).toHaveBeenCalled());
    const moved = savedPayload().mapConfig.amenities.features[0];
    expect(moved!.geometry.coordinates).toEqual([CLICK.longitude, CLICK.latitude]);
    expect(moved!.properties.label).toBe('Water');
  });

  it('places the venue, a stage and a named amenity with one click each, then lets go of the map', async () => {
    await renderEditor();
    const map = await screen.findByText('stub map');
    fireEvent.change(screen.getByLabelText('Amenity label (optional)'), { target: { value: 'First aid' } });
    for (const name of ['Set on map', 'Set Main location', 'Place Medical']) {
      fireEvent.click(screen.getByRole('button', { name }));
      expect(screen.getByRole('status')).not.toBeEmptyDOMElement();
      fireEvent.click(map);
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
      // Nothing is armed, so this click places nothing.
      fireEvent.click(map);
    }
    expect((screen.getByLabelText('Amenity label (optional)') as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByText('Save map'));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(savedPayload()).toMatchObject({ ...CLICK, stages: [CLICK] });
    expect(savedPayload().mapConfig.amenities.features).toEqual([
      water,
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [CLICK.longitude, CLICK.latitude] },
        properties: { id: expect.any(String), amenityType: 'medical', label: 'First aid' },
      },
    ]);
  });

  it('says the zone can be finished once it has three points, and does not save around an unfinished zone', async () => {
    await renderEditor();
    fireEvent.change(screen.getByLabelText('Zone label'), { target: { value: 'Camping' } });
    fireEvent.click(screen.getByText('Draw a zone'));
    const map = await screen.findByText('stub map');
    fireEvent.click(map);
    fireEvent.click(map);
    expect(screen.getByText('Tap or click the map to add zone points (2 added — need 3+)')).toBeTruthy();
    fireEvent.click(map);
    expect(screen.getByText('Finish the zone, or tap or click the map to add more points (3 added)')).toBeTruthy();
    fireEvent.click(screen.getByText('Save map'));
    expect(put).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith('Finish or cancel the zone you are drawing, then save the map.', 'error');
  });

  it.each(['Venue coordinates', 'Main coordinates'])('does not save or leave around text in %s that was never applied', async (label) => {
    const onClose = vi.fn();
    await renderEditor({ onClose });
    fireEvent.change(screen.getByLabelText(label), { target: { value: '28.5, -81.3' } });
    fireEvent.click(screen.getByText('Save map'));
    expect(put).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^You typed coordinates/), 'error');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    fireEvent.change(screen.getByLabelText(label), { target: { value: '' } });
    fireEvent.click(screen.getByText('Save map'));
    await waitFor(() => expect(put).toHaveBeenCalled());
  });

  it.each([2, 4])('does not save around %i site-plan corners that were never applied, and lets the admin go back to them', async (count) => {
    await renderEditor();
    fireEvent.change(screen.getByLabelText('Site-plan image URL'), { target: { value: 'https://example.com/plan.png' } });
    fireEvent.click(screen.getByText('Set corners'));
    const map = await screen.findByText('stub map');
    for (let i = 0; i < count; i++) fireEvent.click(map);
    // Another tool takes over the map, and the image link is cleared: the corners are still waiting.
    fireEvent.click(screen.getByRole('button', { name: 'Set Main location' }));
    fireEvent.change(screen.getByLabelText('Site-plan image URL'), { target: { value: '' } });
    fireEvent.click(screen.getByText('Save map'));
    expect(put).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.stringMatching(/site-plan corners/), 'error');
    fireEvent.click(screen.getByText('Set corners'));
    expect(screen.getByText(`${count}/4 corners`)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]!);
    fireEvent.click(screen.getByText('Save map'));
    await waitFor(() => expect(put).toHaveBeenCalled());
  });

  it('reports a save to its parent, and not a failed one', async () => {
    const onSaved = vi.fn();
    await renderEditor({ onSaved });
    put.mockRejectedValueOnce(new Error('down'));
    fireEvent.click(screen.getByText('Save map'));
    await waitFor(() => expect((screen.getByText('Save map') as HTMLButtonElement).disabled).toBe(false));
    expect(onSaved).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Save map'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });

  const useVenue = (text: string) => {
    fireEvent.change(screen.getByLabelText('Venue coordinates'), { target: { value: text } });
    fireEvent.click(screen.getByText('Use'));
  };

  it.each([
    ['the save', put],
    ['the refresh after it', get],
  ])('keeps a venue moved during %s as unsaved, and the next save sends it', async (_step, request) => {
    await renderEditor();
    useVenue('28.5, -81.3');
    let answer!: (value: unknown) => void;
    request.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const before = request.mock.calls.length;
    fireEvent.click(screen.getByText('Save map'));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(before + 1));
    useVenue('29.5, -82.3');
    answer(festival({ latitude: 28.5, longitude: -81.3 }));
    fireEvent.click(await screen.findByText('Save map'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    expect(put.mock.calls[1]![1]).toMatchObject({ latitude: 29.5, longitude: -82.3 });
  });

  it('does not send the venue again once a save took it', async () => {
    await renderEditor();
    useVenue('28.5, -81.3');
    fireEvent.click(screen.getByText('Save map'));
    expect(await screen.findByText('Saved')).toBeTruthy();
    fireEvent.click(await screen.findByText('Save map'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    expect('latitude' in put.mock.calls[1]![1]).toBe(false);
  });

  it('refuses a site-plan image over 10 MB without uploading', async () => {
    await renderEditor();
    const file = new File(['x'], 'plan.png', { type: 'image/png' });
    Object.defineProperty(file, 'size', { value: 10 * 1024 * 1024 + 1 });
    fireEvent.change(screen.getByLabelText('Site-plan image file'), { target: { files: [file] } });
    expect(await screen.findByText('The image must be 10 MB or smaller.')).toBeTruthy();
    expect(uploadSiteplanImage).not.toHaveBeenCalled();
  });

  it('Add stages calls onEditFestival straight away when nothing changed', async () => {
    get.mockResolvedValue(festival({ stages: [] }));
    const onEditFestival = vi.fn();
    await renderEditor({ onEditFestival });
    expect(screen.getByText('This festival has no stages yet.')).toBeTruthy();
    fireEvent.click(screen.getByText('Add stages'));
    expect(onEditFestival).toHaveBeenCalledTimes(1);
  });

  it('Add stages asks first when the map has unsaved changes', async () => {
    get.mockResolvedValue(festival({ stages: [] }));
    const onEditFestival = vi.fn();
    await renderEditor({ onEditFestival });
    fireEvent.change(screen.getByLabelText('Venue coordinates'), { target: { value: '28.5, -81.3' } });
    fireEvent.click(screen.getByText('Use'));
    fireEvent.click(screen.getByText('Add stages'));
    expect(onEditFestival).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(onEditFestival).toHaveBeenCalledTimes(1));
  });

  it('saves a typed /tiles/ path as the offline map and keeps the amenities', async () => {
    await renderEditor();
    fireEvent.change(screen.getByLabelText('Offline map file'), { target: { value: '/tiles/fest-2026.pmtiles' } });
    fireEvent.change(screen.getByLabelText('Offline map credit'), { target: { value: 'OSM' } });
    fireEvent.click(screen.getByText('Save map'));
    await waitFor(() => expect(put).toHaveBeenCalled());
    const config = savedPayload().mapConfig as unknown as { offlineBasemap: unknown; amenities: unknown };
    expect(config.offlineBasemap).toEqual({ pmtilesUrl: '/tiles/fest-2026.pmtiles', attribution: 'OSM' });
    expect(config.amenities).toBeTruthy();
  });

  it('blocks Save while the offline map value is invalid, so the old value is not kept silently', async () => {
    get.mockResolvedValue(festival({ mapConfig: { version: 1, offlineBasemap: { pmtilesUrl: 'https://festie.us/tiles/a.pmtiles' } } }));
    await renderEditor();
    for (const bad of ['http://example.com/a.pmtiles', 'https://']) {
      fireEvent.change(screen.getByLabelText('Offline map file'), { target: { value: bad } });
      expect(screen.getByRole('alert')).toHaveTextContent('Fix it or clear the field');
      expect((screen.getByText('Save map') as HTMLButtonElement).disabled).toBe(true);
    }
    fireEvent.click(screen.getByText('Save map'));
    expect(put).not.toHaveBeenCalled();
  });

  it('removes the offline map when the field is cleared', async () => {
    get.mockResolvedValue(festival({ mapConfig: { version: 1, offlineBasemap: { pmtilesUrl: 'https://festie.us/tiles/a.pmtiles' } } }));
    await renderEditor();
    fireEvent.change(screen.getByLabelText('Offline map file'), { target: { value: '' } });
    fireEvent.click(screen.getByText('Save map'));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect('offlineBasemap' in (savedPayload().mapConfig as object)).toBe(false);
  });

  it('hides the offline map panel from organization members', async () => {
    await renderEditor({ scope: 'manage' });
    expect(screen.queryByLabelText('Offline map file')).toBeNull();
  });

  it('hides Add stages without onEditFestival', async () => {
    get.mockResolvedValue(festival({ stages: [] }));
    await renderEditor();
    expect(screen.queryByText('Add stages')).toBeNull();
  });
});
