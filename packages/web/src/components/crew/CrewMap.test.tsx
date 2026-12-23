import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, renderHook, waitFor, within } from '@testing-library/react';
import type { Festival, PeerLocation, SosEntry } from '@festie/shared/types';
import { useSosMarkers } from './crew-map/useSosMarkers';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { usePeerMarkers } from './crew-map/usePeerMarkers';
import { useStageMarkers } from './crew-map/useStageMarkers';
import { useFestivalStore } from '@festie/shared/stores/festivalStore';
import { amenityIconPath } from '@festie/shared/utils';
import { useAmenityMarkers } from './crew-map/useAmenityMarkers';
import type { GlRefObject, MapRefObject, GlMarker } from './crew-map/mapDom';

// --- Mocks ---
// Guard the maplibre-gl import: the component dynamic-import()s it inside an
// effect, and on the has-pins path that effect runs. We stub the GL library so
// no WebGL/canvas is ever touched in jsdom. The CSS side-import is stubbed too.
const mapInstances: Array<{
  on: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  flyTo: ReturnType<typeof vi.fn>;
}> = [];
const markerElements: HTMLElement[] = [];
vi.mock('maplibre-gl', () => {
  class Map {
    on = vi.fn();
    remove = vi.fn();
    addControl = vi.fn();
    fitBounds = vi.fn();
    flyTo = vi.fn();
    getZoom = () => 15;
    container = document.createElement('div');
    getContainer = () => this.container;
    off = vi.fn();
    constructor() {
      mapInstances.push(this as unknown as (typeof mapInstances)[number]);
    }
  }
  class Marker {
    constructor(opts?: { element?: HTMLElement }) {
      if (opts?.element) markerElements.push(opts.element);
    }
    remove() {}
    setLngLat() {
      return this;
    }
    setPopup() {
      return this;
    }
    addTo() {
      return this;
    }
  }
  class Popup {
    setHTML() {
      return this;
    }
    setDOMContent() {
      return this;
    }
  }
  class NavigationControl {}
  class LngLatBounds {
    extend() {
      return this;
    }
  }
  // maplibre-gl v6 is ESM-only with NO default export — mirror its named shape.
  return { Map, Marker, Popup, NavigationControl, LngLatBounds, addProtocol: vi.fn(), setWorkerUrl: vi.fn() };
});
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));
// The `?worker&url` side-import exists so Vite emits the GL worker chunk; jsdom
// has no worker to point at, so stub the URL it resolves to.
vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url', () => ({ default: 'stub-worker-url' }));

// Drive pin-derivation deterministically: the real shared util is pure, but
// mocking it keeps this test focused on CrewMap's own branching (empty vs map).
const { extractMeetingPointPins, extractStagePins, extractAmenityPins, hasOfflineBasemap, pmtilesImport } = vi.hoisted(
  () => ({
  extractMeetingPointPins: vi.fn(),
  extractStagePins: vi.fn(() => [] as unknown[]),
  extractAmenityPins: vi.fn(() => [] as unknown[]),
  hasOfflineBasemap: vi.fn(() => false),
  pmtilesImport: vi.fn(),
  }),
);
// The pmtiles protocol is registered by a dynamic import inside the map-lifecycle
// effect. Stub the module so the offline-basemap branch can be driven, and so a
// failed chunk load — the normal offline-first failure — can be simulated.
vi.mock('pmtiles', () => pmtilesImport());
vi.mock('@festie/shared/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@festie/shared/utils')>()),
  extractMeetingPointPins,
  extractStagePins,
  extractAmenityPins,
  extractZones: () => [],
  zonesGeoJSON: () => ({ type: 'FeatureCollection', features: [] }),
  zoneLabels: () => [],
  extractSiteplan: () => null,
  siteplanImageSource: () => null,
  pinsCentroid: (pins: Array<{ latitude: number; longitude: number }>) =>
    pins.length ? { latitude: pins[0]!.latitude, longitude: pins[0]!.longitude } : null,
  // Mirror the real precedence enough for these tests: with no map-config the
  // camera centres on the first pin (centroid stand-in) and never fits bounds.
  pickFestivalCamera: (_festival: unknown, pins: Array<{ latitude: number; longitude: number }>) => ({
    center: pins.length ? { latitude: pins[0]!.latitude, longitude: pins[0]!.longitude } : null,
    bounds: null,
  }),
  formatStaleness: () => 'as of just now',
  // Needed by the map-lifecycle effect itself: without these four the effect
  // threw on the first missing export and no GL map was ever constructed, so
  // the maplibre-gl mock below went unexercised.
  pickMapStyle: () => ({ version: 8, sources: {}, layers: [] }),
  hasOfflineBasemap,
  buildPursuit: () => null,
}));

vi.mock('lucide-react', () => ({
  Heart: () => <span />,
  Music: () => <span />,
  User: () => <span />,
  Bell: () => <span />,
  Inbox: () => <span />,
  Users: () => <span />,
  WifiOff: () => <span />,
  AlertCircle: () => <span />,
  Compass: () => <span />,
  MapPin: () => <span data-testid="map-pin-icon" />,
  AlertTriangle: () => <span data-testid="alert-icon" />,
  Navigation: () => <span />,
  X: () => <span />,
  LocateFixed: () => <span />,
  Loader2: () => <span data-testid="locating-spinner" />,
}));

const basemap = vi.hoisted(() => ({ cached: false }));
vi.mock('../../lib/basemapCache', () => ({
  basemapSupported: () => true,
  basemapCacheInfo: vi.fn(async () => ({ cached: basemap.cached, syncedAt: null })),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

import { useUIStore } from '@festie/shared/stores/uiStore';
import CrewMap from './CrewMap';

const POINT_WITH_COORDS = {
  id: 'mp1',
  label: 'Main Gate',
  location: 'By the entrance',
  active: true,
  latitude: 41.88,
  longitude: -87.62,
};
const POINT_NO_COORDS = { id: 'mp2', label: 'Food court', location: 'Center', active: true };

beforeEach(() => {
  vi.clearAllMocks();
  mapInstances.length = 0;
  markerElements.length = 0;
  hasOfflineBasemap.mockReturnValue(false);
  extractStagePins.mockReturnValue([]);
  extractAmenityPins.mockReturnValue([]);
});

describe('CrewMap', () => {
  it('renders the empty state when no points have coords', () => {
    // No coord-bearing points → util yields no pins.
    extractMeetingPointPins.mockReturnValue([]);
    render(<CrewMap meetingPoints={[POINT_NO_COORDS]} />);
    expect(screen.getByText('No mapped meeting points yet')).toBeInTheDocument();
    expect(screen.getByText(/add a location to a meeting point/i)).toBeInTheDocument();
    // It must NOT attempt to construct a GL map on the empty path.
    expect(mapInstances).toHaveLength(0);
  });

  it('makes the full-page empty state a width-capped panel near the top, and leaves the Meet tab block inline', () => {
    extractMeetingPointPins.mockReturnValue([]);
    const festival = { id: 'f1' } as unknown as Festival;
    const { unmount } = render(<CrewMap fill meetingPoints={[]} festival={festival} />);
    const wrap = screen.getByTestId('map-empty');
    expect(wrap.className).toContain('mx-auto');
    expect(wrap.className).toContain('max-w-md');
    expect(wrap.className).toContain('pt-12');
    expect(wrap.firstElementChild!.className).toContain('border-border');
    unmount();
    render(<CrewMap hasList meetingPoints={[]} festival={festival} />);
    expect(screen.getByTestId('map-empty').className).not.toContain('max-w-md');
    expect(screen.getByTestId('map-empty').firstElementChild!.className).not.toContain('border-border');
  });

  it('renders the map container, not the empty state, when authoring with nothing to plot', () => {
    extractMeetingPointPins.mockReturnValue([]);
    render(<CrewMap meetingPoints={[]} authoring />);
    expect(screen.queryByText('No mapped meeting points yet')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Festival map')).toBeInTheDocument();
    expect(screen.getByText('Tap Set location, then tap the map.')).toBeInTheDocument();
  });

  it('keeps the add-a-location hint on the Meet tab map of an unmapped festival', () => {
    extractMeetingPointPins.mockReturnValue([]);
    render(<CrewMap hasList meetingPoints={[]} festival={{ id: 'f1' } as unknown as Festival} />);
    expect(screen.getByText("This festival isn't mapped yet")).toBeInTheDocument();
    expect(screen.getByText(/add a location to a meeting point/i)).toBeInTheDocument();
  });

  it('leads with "isn\'t mapped yet" when a festival is selected but has nothing to plot', () => {
    extractMeetingPointPins.mockReturnValue([]);
    render(<CrewMap meetingPoints={[]} festival={{ id: 'f1' } as unknown as Festival} />);
    expect(screen.getByText("This festival isn't mapped yet")).toBeInTheDocument();
    expect(screen.queryByText('No mapped meeting points yet')).not.toBeInTheDocument();
  });

  it('renders the map container (not the empty state) when at least one pin has coords', () => {
    extractMeetingPointPins.mockReturnValue([
      {
        id: 'mp1',
        kind: 'meeting-point',
        label: 'Main Gate',
        sublabel: 'By the entrance',
        latitude: 41.88,
        longitude: -87.62,
      },
    ]);
    render(<CrewMap meetingPoints={[POINT_WITH_COORDS]} />);
    expect(screen.queryByText('No mapped meeting points yet')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Crew map with meeting points')).toBeInTheDocument();
    // Single-pin count copy.
    expect(screen.getByText(/1 mapped meeting point/)).toBeInTheDocument();
  });

  it('sizes the canvas with h-72 by default and canvasClassName when given', () => {
    extractMeetingPointPins.mockReturnValue([]);
    const { rerender } = render(<CrewMap meetingPoints={[]} authoring />);
    const label = 'Festival map';
    expect(screen.getByLabelText(label)).toHaveClass('h-72');
    rerender(<CrewMap meetingPoints={[]} authoring canvasClassName="h-96" />);
    expect(screen.getByLabelText(label)).toHaveClass('h-96');
    expect(screen.getByLabelText(label)).not.toHaveClass('h-72');
  });

  it('labels the map region by the festival when there is no crew data', () => {
    extractMeetingPointPins.mockReturnValue([]);
    render(<CrewMap meetingPoints={[]} authoring festival={{ id: 'f1', name: 'Wasteland' } as unknown as Festival} />);
    expect(screen.getByLabelText('Wasteland map with stages and amenities')).toBeInTheDocument();
  });

  it('fills its parent instead of a fixed height when fill is set', () => {
    extractMeetingPointPins.mockReturnValue([]);
    render(<CrewMap meetingPoints={[]} authoring fill />);
    const canvas = screen.getByLabelText('Festival map');
    expect(canvas).toHaveClass('h-full');
    expect(canvas).not.toHaveClass('h-72');
    expect(canvas.parentElement).toHaveClass('flex-1');
    expect(canvas.parentElement).toHaveClass('-mx-4', 'sm:mx-0');
  });

  it('derives pins from the provided meeting points via the shared util', () => {
    extractMeetingPointPins.mockReturnValue([]);
    render(<CrewMap meetingPoints={[POINT_WITH_COORDS, POINT_NO_COORDS]} />);
    expect(extractMeetingPointPins).toHaveBeenCalledWith([POINT_WITH_COORDS, POINT_NO_COORDS]);
  });

  it('renders the map (not the empty state) when there are live peers but no pins', () => {
    extractMeetingPointPins.mockReturnValue([]);
    const peers = [
      { crewId: 'c1', userId: 'u1', username: 'Dana', lat: 41.88, lng: -87.62, capturedAt: 'x', serverAt: 'x' },
    ];
    render(<CrewMap meetingPoints={[]} peers={peers} />);
    expect(screen.queryByText('No mapped meeting points yet')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Crew map with meeting points and live locations')).toBeInTheDocument();
    // Honest count copy reflects live crew members.
    expect(screen.getByText(/1 live crew member/)).toBeInTheDocument();
  });

  it('pluralizes the live-crew count copy', () => {
    extractMeetingPointPins.mockReturnValue([]);
    const peers = [
      { crewId: 'c1', userId: 'u1', username: 'Dana', lat: 41.88, lng: -87.62, capturedAt: 'x', serverAt: 'x' },
      { crewId: 'c1', userId: 'u2', username: 'Eli', lat: 41.89, lng: -87.63, capturedAt: 'x', serverAt: 'x' },
    ];
    render(<CrewMap meetingPoints={[]} peers={peers} />);
    expect(screen.getByText(/2 live crew members/)).toBeInTheDocument();
  });

  it('renders the map when only an SOS with a position is present', () => {
    extractMeetingPointPins.mockReturnValue([]);
    const sos = {
      crewId: 'c1',
      userId: 'u1',
      username: 'Dana',
      raisedAt: 'x',
      position: { lat: 41.88, lng: -87.62, capturedAt: 'x' },
    };
    render(<CrewMap meetingPoints={[]} activeSosList={[sos]} />);
    expect(screen.queryByText('No mapped meeting points yet')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Crew map with meeting points and live locations')).toBeInTheDocument();
  });

  it('explains an unmapped festival in the footer even when no pin is plotted', () => {
    extractMeetingPointPins.mockReturnValue([]);
    const peers = [
      { crewId: 'c1', userId: 'u1', username: 'Dana', lat: 41.88, lng: -87.62, capturedAt: 'x', serverAt: 'x' },
    ];
    render(<CrewMap meetingPoints={[]} peers={peers} />);
    expect(screen.getByText('1 live crew member · no stages or amenities mapped yet')).toBeInTheDocument();
  });

  it('stays in the empty state for an SOS that has no position', () => {
    extractMeetingPointPins.mockReturnValue([]);
    const sos = { crewId: 'c1', userId: 'u1', username: 'Dana', raisedAt: 'x' };
    render(<CrewMap meetingPoints={[]} activeSosList={[sos]} />);
    expect(screen.getByText('No mapped meeting points yet')).toBeInTheDocument();
    expect(mapInstances).toHaveLength(0);
  });

  // maplibre-gl v6 is ESM-only with no default export. This asserts the map is
  // really constructed off the dynamic import, so reintroducing `.default`
  // (which would be undefined) fails here instead of only in the browser.
  it('constructs a GL map from the maplibre-gl module namespace', async () => {
    extractMeetingPointPins.mockReturnValue([
      { id: 'mp1', kind: 'meeting-point', label: 'Main Gate', sublabel: '', latitude: 41.88, longitude: -87.62 },
    ]);
    render(<CrewMap meetingPoints={[POINT_WITH_COORDS]} />);
    await waitFor(() => expect(mapInstances).toHaveLength(1));
  });

  describe('map load errors', () => {
    const PIN = { id: 'mp1', kind: 'meeting-point', label: 'Main Gate', sublabel: '', latitude: 41.88, longitude: -87.62 };
    function handler(i: number, name: string): (e?: unknown) => void {
      const call = mapInstances[i]!.on.mock.calls.find((c) => c[0] === name);
      return call![1] as (e?: unknown) => void;
    }

    it('ignores a single tile error and keeps the map', async () => {
      extractMeetingPointPins.mockReturnValue([PIN]);
      render(<CrewMap meetingPoints={[POINT_WITH_COORDS]} />);
      await waitFor(() => expect(mapInstances).toHaveLength(1));
      act(() => handler(0, 'error')({ sourceId: 'openmaptiles' }));
      expect(screen.queryByText(/needs signal/)).toBeNull();
    });

    it('shows a retry that rebuilds the map after a fatal error', async () => {
      extractMeetingPointPins.mockReturnValue([PIN]);
      render(<CrewMap meetingPoints={[POINT_WITH_COORDS]} />);
      await waitFor(() => expect(mapInstances).toHaveLength(1));
      act(() => handler(0, 'error')({}));
      expect(screen.getByText('The map couldn’t load. Check your connection and try again.')).toBeTruthy();
      expect(screen.queryByText(/listed below/)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await waitFor(() => expect(mapInstances).toHaveLength(2));
    });
  });

  it('retries the pmtiles registration after a failed chunk load', async () => {
    // The registration latch is process-global, so a failed attempt that left it
    // claimed would skip registration for every later mount and leave the offline
    // vector basemap dead until a full reload.
    const maplibregl = await import('maplibre-gl');
    hasOfflineBasemap.mockReturnValue(true);
    extractMeetingPointPins.mockReturnValue([
      { id: 'mp1', kind: 'meeting-point', label: 'Main Gate', sublabel: '', latitude: 41.88, longitude: -87.62 },
    ]);

    // First mount: the pmtiles chunk is not in the service-worker cache.
    pmtilesImport.mockImplementation(() => {
      throw new Error('chunk load failed');
    });
    const first = render(<CrewMap meetingPoints={[POINT_WITH_COORDS]} />);
    await waitFor(() => expect(maplibregl.addProtocol).not.toHaveBeenCalled());
    first.unmount();

    // Second mount: the chunk loads. The latch must have released.
    pmtilesImport.mockReturnValue({ Protocol: class { tile = vi.fn(); } });
    render(<CrewMap meetingPoints={[POINT_WITH_COORDS]} />);
    await waitFor(() => expect(maplibregl.addProtocol).toHaveBeenCalledWith('pmtiles', expect.anything()));
  });
});

// The SOS marker DOM element is built inside the useSosMarkers hook (never
// reached via a full CrewMap render in jsdom — see the "marker code is inert
// there" note atop CrewMap.tsx). Drive the hook directly with fake map/gl
// handles so the SOS marker's a11y attributes and Enter/Space handling — the
// same treatment the other four marker hooks already give theirs — are
// actually exercised.
describe('useSosMarkers keyboard accessibility', () => {
  const sos: SosEntry = {
    crewId: 'c1',
    userId: 'u1',
    username: 'Dana',
    raisedAt: 'x',
    position: { lat: 41.88, lng: -87.62, capturedAt: 'x' },
  };

  class FakeMarker {
    element: HTMLElement;
    togglePopup = vi.fn();
    constructor(opts: { element: HTMLElement }) {
      this.element = opts.element;
    }
    setLngLat() {
      return this;
    }
    setPopup() {
      return this;
    }
    addTo() {
      return this;
    }
  }
  let popupDom: HTMLElement | null = null;
  class FakePopup {
    setDOMContent(el: HTMLElement) {
      popupDom = el;
      return this;
    }
  }

  function setup() {
    const fakeMap = { flyTo: vi.fn() } as unknown as MapRefObject['current'];
    const fakeGl = { Marker: FakeMarker, Popup: FakePopup } as unknown as GlRefObject['current'];
    const mapRef: MapRefObject = { current: fakeMap };
    const glRef: GlRefObject = { current: fakeGl };
    const markersRef = { current: new Map<string, GlMarker>() };
    const framedRef = { current: new Set<string>() };
    const selectPursue = vi.fn();
    renderHook(() =>
      useSosMarkers(mapRef, glRef, 'ready', [sos], sos.userId, `${sos.userId}:41.88,-87.62`, markersRef, framedRef, selectPursue),
    );
    const marker = markersRef.current.get('u1') as unknown as FakeMarker;
    return { marker, selectPursue };
  }

  it('makes the SOS marker a keyboard-focusable button (role + tabindex), matching the other marker types', () => {
    const { marker } = setup();
    expect(marker.element.getAttribute('role')).toBe('button');
    expect(marker.element.getAttribute('tabindex')).toBe('0');
  });

  it('opens the popup and pursues the raiser on Enter, same as clicking it', () => {
    const { marker, selectPursue } = setup();
    // The build effect already toggles the popup once itself (frame-once on
    // first appearance) — assert the keydown triggers one MORE toggle, not an
    // absolute count.
    const togglesBeforeKeydown = marker.togglePopup.mock.calls.length;
    marker.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(marker.togglePopup.mock.calls.length).toBe(togglesBeforeKeydown + 1);
    expect(selectPursue).toHaveBeenCalledWith({
      id: 'sos:u1',
      label: 'Dana — SOS',
      coord: { latitude: 41.88, longitude: -87.62 },
    });
  });

  it("offers directions to another member's SOS but not to your own", () => {
    setup();
    expect(popupDom?.querySelector('a.festie-sos-link')).not.toBeNull();
    useAuthStore.setState({ user: { id: 'u1', username: 'Dana' } as never });
    try {
      setup();
      expect(popupDom?.querySelector('a.festie-sos-link')).toBeNull();
    } finally {
      useAuthStore.setState({ user: null });
    }
  });
});

// --- Place card, Nearest, self dot and focus (T49) ---
const FESTIVAL = { id: 'f1' } as unknown as Festival;
const STAGE_PIN = { id: 's1', kind: 'stage', label: 'Mainstage', latitude: 28.5, longitude: -81.4 };
const amenity = (id: string, amenityType: string, label: string) => ({
  id,
  kind: 'amenity',
  label,
  amenityType,
  latitude: 28.5,
  longitude: -81.4,
});

const watchPosition = vi.fn();
function stubGeolocation() {
  watchPosition.mockReset().mockReturnValue(1);
  Object.defineProperty(global.navigator, 'geolocation', {
    configurable: true,
    value: { watchPosition, clearWatch: vi.fn(), getCurrentPosition: vi.fn() },
  });
}

async function renderReadyMap(props: Partial<React.ComponentProps<typeof CrewMap>> = {}) {
  // One meeting pin so the map renders even when no stages or amenities are mapped.
  extractMeetingPointPins.mockReturnValue([
    { id: 'mp1', kind: 'meeting-point', label: 'Main Gate', sublabel: '', latitude: 41.88, longitude: -87.62 },
  ]);
  const view = render(<CrewMap meetingPoints={[]} festival={FESTIVAL} {...props} />);
  await waitFor(() => expect(mapInstances).toHaveLength(1));
  const load = mapInstances[0]!.on.mock.calls.find((c) => c[0] === 'load')![1] as () => void;
  act(() => load());
  return view;
}

describe('CrewMap attribution', () => {
  it('collapses the compact credit once the map has loaded', async () => {
    await act(async () => {});
    mapInstances.length = 0;
    extractMeetingPointPins.mockReturnValue([
      { id: 'mp1', kind: 'meeting-point', label: 'Main Gate', sublabel: '', latitude: 41.88, longitude: -87.62 },
    ]);
    render(<CrewMap meetingPoints={[]} festival={FESTIVAL} />);
    await waitFor(() => expect(mapInstances).toHaveLength(1));
    const map = mapInstances[0] as unknown as { container: HTMLElement; on: ReturnType<typeof vi.fn> };
    map.container.innerHTML = '<details class="maplibregl-ctrl-attrib maplibregl-compact maplibregl-compact-show"></details>';
    const load = map.on.mock.calls.find((c) => c[0] === 'load')![1] as () => void;
    act(() => load());
    expect(map.container.querySelector('.maplibregl-ctrl-attrib')).not.toHaveClass('maplibregl-compact-show');
  });
});

describe('CrewMap offline basemap notice', () => {
  const withBasemap = {
    id: 'f1',
    mapConfig: { offlineBasemap: { pmtilesUrl: 'https://cdn.example.com/a.pmtiles' } },
  } as unknown as Festival;

  beforeEach(() => {
    hasOfflineBasemap.mockReturnValue(true);
    pmtilesImport.mockReturnValue({ Protocol: class { tile = vi.fn(); } });
    extractMeetingPointPins.mockReturnValue([
      { id: 'mp1', kind: 'meeting-point', label: 'Main Gate', sublabel: '', latitude: 41.88, longitude: -87.62 },
    ]);
  });
  afterEach(() => useUIStore.setState({ offlineMode: false }));

  it('says the base map is not saved when offline and it was never downloaded', async () => {
    basemap.cached = false;
    useUIStore.setState({ offlineMode: true });
    render(<CrewMap meetingPoints={[]} festival={withBasemap} />);
    expect(await screen.findByText(/Base map not saved/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Picks' })).toHaveAttribute('href', '/picks');
  });

  it('stays quiet when the base map is saved, and when online', async () => {
    basemap.cached = true;
    useUIStore.setState({ offlineMode: true });
    const { unmount } = render(<CrewMap meetingPoints={[]} festival={withBasemap} />);
    await waitFor(() => expect(mapInstances).toHaveLength(1));
    expect(screen.queryByText(/Base map not saved/)).toBeNull();
    unmount();
    basemap.cached = false;
    useUIStore.setState({ offlineMode: false });
    render(<CrewMap meetingPoints={[]} festival={withBasemap} />);
    expect(screen.queryByText(/Base map not saved/)).toBeNull();
  });
});

describe('CrewMap place card and Nearest', () => {
  beforeEach(stubGeolocation);

  it('labels filter chips with readable names, never the raw enum or the word pursue', () => {
    extractMeetingPointPins.mockReturnValue([]);
    extractAmenityPins.mockReturnValue([amenity('a1', 'atm', 'ATM'), amenity('a2', 'info', 'Info')]);
    render(<CrewMap meetingPoints={[]} festival={FESTIVAL} />);
    expect(screen.getByRole('button', { name: 'Show ATM on map', pressed: false })).toHaveTextContent('ATM');
    expect(screen.getByRole('button', { name: 'Show Info on map', pressed: false })).toHaveTextContent('Info');
    expect(screen.queryByText(/pursu/i)).toBeNull();
    expect(document.body.innerHTML).not.toMatch(/pursu/i);
  });

  it('puts every chip in one named row, the three Nearest types first', () => {
    extractMeetingPointPins.mockReturnValue([]);
    extractAmenityPins.mockReturnValue([amenity('a1', 'atm', 'ATM'), amenity('a2', 'medical', 'First aid')]);
    render(<CrewMap meetingPoints={[]} festival={FESTIVAL} />);
    const row = screen.getByRole('group', { name: 'Filter amenities by category' });
    expect(within(row).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Show the way to the nearest medical',
      'Show the way to the nearest water',
      'Show the way to the nearest restroom',
      'Show ATM on map',
    ]);
    expect(row).toHaveTextContent(/^MedicalWaterRestroomsATM$/);
  });

  it('says so when no medical pin is mapped and offers Call 911', () => {
    extractMeetingPointPins.mockReturnValue([]);
    extractAmenityPins.mockReturnValue([amenity('a1', 'water', 'Water')]);
    render(<CrewMap meetingPoints={[]} festival={FESTIVAL} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the way to the nearest medical' }));
    expect(screen.getAllByText(/No medical tent is mapped/)[0]).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Call 911' })).toHaveAttribute('href', 'tel:911');
    expect(screen.getByRole('link', { name: 'Call 911' })).toHaveClass('min-h-11');
    expect(watchPosition).not.toHaveBeenCalled();
  });

  it('starts location and shows Finding you when a medical pin exists and there is no fix', () => {
    extractMeetingPointPins.mockReturnValue([]);
    extractAmenityPins.mockReturnValue([amenity('a1', 'medical', 'First aid')]);
    render(<CrewMap meetingPoints={[]} festival={FESTIVAL} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the way to the nearest medical' }));
    expect(watchPosition).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Finding you…')).toBeInTheDocument();
  });

  it('shows no Show my location button while authoring', async () => {
    await renderReadyMap({ authoring: true });
    expect(screen.queryByRole('button', { name: 'Show my location' })).toBeNull();
  });

  it('offers a Skip map markers button that moves focus to Show my location', async () => {
    await renderReadyMap();
    fireEvent.click(screen.getByRole('button', { name: 'Skip map markers' }));
    expect(screen.getByRole('button', { name: 'Show my location' })).toHaveFocus();
  });

  it('adds the self dot only once a fix exists', async () => {
    await renderReadyMap();
    expect(markerElements.some((el) => el.classList.contains('festie-self-marker'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Show my location' }));
    expect(watchPosition).toHaveBeenCalledTimes(1);
    act(() => watchPosition.mock.calls[0]![0]({ coords: { latitude: 28.5, longitude: -81.4, accuracy: 20 } }));
    const dot = markerElements.find((el) => el.classList.contains('festie-self-marker'));
    expect(dot).toBeDefined();
    expect(dot!.getAttribute('aria-label')).toBe('You are here, accurate to about 20 m');
    expect(mapInstances[0]!.flyTo).toHaveBeenCalled();
  });

  it('tells the user when Show my location is blocked', async () => {
    await renderReadyMap();
    fireEvent.click(screen.getByRole('button', { name: 'Show my location' }));
    act(() => watchPosition.mock.calls[0]![1]({ code: 1 }));
    expect(screen.getAllByText(/Location is off or blocked/)[0]).toBeInTheDocument();
  });

  it('shows the failure status over the map with a Try again, and marks the button busy while locating', async () => {
    await renderReadyMap();
    const button = screen.getByRole('button', { name: 'Show my location' });
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-busy', 'true');
    act(() => watchPosition.mock.calls[0]![1]({ code: 3 }));
    expect(button).toHaveAttribute('aria-busy', 'false');
    const notice = screen.getAllByText(/Can't get a GPS fix/).at(-1)!;
    expect(screen.getByRole('region', { name: /Crew map/ }).parentElement).toContainElement(notice);
    expect(screen.getByTestId('map-announcer')).toHaveTextContent("Can't get a GPS fix");
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('says a blocked location once while the way bar already says it', async () => {
    extractStagePins.mockReturnValue([STAGE_PIN]);
    await renderReadyMap({ focusPinId: 's1' });
    fireEvent.click(await screen.findByRole('button', { name: 'Show the way' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show my location' }));
    act(() => watchPosition.mock.calls[0]![1]({ code: 1 }));
    expect(screen.getAllByText(/Location is off or blocked/)).toHaveLength(1);
  });

  it('says how far a distant fix is and Show festival flies back to the venue', async () => {
    await renderReadyMap();
    fireEvent.click(screen.getByRole('button', { name: 'Show my location' }));
    act(() => watchPosition.mock.calls[0]![0]({ coords: { latitude: 28.5, longitude: -81.4, accuracy: 20 } }));
    expect(screen.getByRole('status')).toHaveTextContent(/km from/);
    fireEvent.click(screen.getByRole('button', { name: 'Show festival' }));
    expect(mapInstances[0]!.flyTo).toHaveBeenLastCalledWith(expect.objectContaining({ center: [-87.62, 41.88], zoom: 15 }));
    expect(screen.queryByText(/km from/)).toBeNull();
  });

  it('gives no far-away notice for a fix at the venue', async () => {
    await renderReadyMap();
    fireEvent.click(screen.getByRole('button', { name: 'Show my location' }));
    act(() => watchPosition.mock.calls[0]![0]({ coords: { latitude: 41.88, longitude: -87.62, accuracy: 20 } }));
    expect(screen.queryByText(/km from|m from/)).toBeNull();
  });

  it('does not let a late fix from a failed Show my location override a Nearest pick', async () => {
    extractAmenityPins.mockReturnValue([amenity('a1', 'water', 'Water')]);
    await renderReadyMap();
    fireEvent.click(screen.getByRole('button', { name: 'Show my location' }));
    act(() => watchPosition.mock.calls[0]![1]({ code: 3 }));
    fireEvent.click(screen.getByRole('button', { name: 'Show the way to the nearest water' }));
    act(() => watchPosition.mock.calls[1]![0]({ coords: { latitude: 10, longitude: 10, accuracy: 20 } }));
    expect(mapInstances[0]!.flyTo).toHaveBeenLastCalledWith(expect.objectContaining({ center: [-81.4, 28.5], zoom: 16 }));
  });

  it('gives no far-away notice for a coarse fix whose error radius covers the distance', async () => {
    await renderReadyMap();
    fireEvent.click(screen.getByRole('button', { name: 'Show my location' }));
    act(() => watchPosition.mock.calls[0]![0]({ coords: { latitude: 41.92, longitude: -87.62, accuracy: 6000 } }));
    expect(mapInstances[0]!.flyTo).toHaveBeenLastCalledWith(expect.objectContaining({ center: [-87.62, 41.92] }));
    expect(screen.queryByText(/km from/)).toBeNull();
  });

  it('lets a Show my location tap replace a Nearest tap that still waits for a fix', async () => {
    extractAmenityPins.mockReturnValue([amenity('a1', 'water', 'Water')]);
    await renderReadyMap();
    fireEvent.click(screen.getByRole('button', { name: 'Show the way to the nearest water' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show my location' }));
    act(() => watchPosition.mock.calls[0]![0]({ coords: { latitude: 10, longitude: 10, accuracy: 20 } }));
    expect(mapInstances[0]!.flyTo).toHaveBeenLastCalledWith(expect.objectContaining({ center: [10, 10], zoom: 16 }));
    expect(screen.queryByRole('button', { name: 'Stop showing the way' })).toBeNull();
  });

  it('opens the card for a mapped focusPinId once and reports it handled', async () => {
    extractStagePins.mockReturnValue([STAGE_PIN]);
    const onFocusHandled = vi.fn();
    await renderReadyMap({ focusPinId: 's1', onFocusHandled });
    expect(await screen.findByRole('dialog', { name: 'Mainstage' })).toBeInTheDocument();
    expect(onFocusHandled).toHaveBeenCalledTimes(1);
    expect(mapInstances[0]!.flyTo).toHaveBeenCalledWith(expect.objectContaining({ zoom: 17 }));
  });

  it('does nothing for an unknown focusPinId', async () => {
    extractStagePins.mockReturnValue([STAGE_PIN]);
    const onFocusHandled = vi.fn();
    await renderReadyMap({ focusPinId: 'nope', onFocusHandled });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onFocusHandled).not.toHaveBeenCalled();
  });
});

describe('CrewMap focus when a control removes itself', () => {
  beforeEach(stubGeolocation);
  afterEach(() => markerElements.forEach((el) => el.remove()));

  // The Marker stub never attaches its element, so put it in the page as MapLibre would.
  function openMarker(className: string) {
    const el = markerElements.find((m) => m.classList.contains(className))!;
    document.body.append(el);
    el.focus();
    fireEvent.click(el);
    return el;
  }
  const canvas = () => screen.getByRole('region', { name: /map/i });

  it('returns to the marker after Show the way and after the way bar closes', async () => {
    await renderReadyMap();
    const marker = openMarker('festie-map-marker');
    fireEvent.click(await screen.findByRole('button', { name: 'Show the way' }));
    expect(marker).toHaveFocus();
    const stop = screen.getByRole('button', { name: 'Stop showing the way' });
    stop.focus();
    fireEvent.click(stop);
    expect(marker).toHaveFocus();
  });

  it('returns to the crew marker that opened the way bar, or to the map once that marker is gone', async () => {
    const peers = [{ crewId: 'c1', userId: 'u1', username: 'Dana', lat: 41.88, lng: -87.62, capturedAt: 'x', serverAt: 'x' }];
    const view = await renderReadyMap({ peers });
    const marker = openMarker('festie-peer-marker');
    let stop = screen.getByRole('button', { name: 'Stop showing the way' });
    stop.focus();
    fireEvent.click(stop);
    expect(marker).toHaveFocus();

    fireEvent.click(marker);
    view.rerender(<CrewMap meetingPoints={[]} festival={FESTIVAL} peers={[]} />);
    marker.remove();
    stop = screen.getByRole('button', { name: 'Stop showing the way' });
    stop.focus();
    fireEvent.click(stop);
    expect(canvas()).toHaveFocus();
  });

  it('goes to the map, not to an older marker, after a Nearest way bar closes', async () => {
    extractAmenityPins.mockReturnValue([amenity('a1', 'water', 'Water')]);
    await renderReadyMap();
    openMarker('festie-map-marker');
    fireEvent.click(screen.getByRole('button', { name: 'Show my location' }));
    act(() => watchPosition.mock.calls[0]![0]({ coords: { latitude: 41.88, longitude: -87.62, accuracy: 20 } }));
    fireEvent.click(screen.getByRole('button', { name: 'Show the way to the nearest water' }));
    const stop = screen.getByRole('button', { name: 'Stop showing the way' });
    stop.focus();
    fireEvent.click(stop);
    expect(canvas()).toHaveFocus();
  });

  it.each(['Show festival', 'Dismiss'])('%s on the far-away notice moves focus to Show my location', async (name) => {
    await renderReadyMap();
    const locate = screen.getByRole('button', { name: 'Show my location' });
    fireEvent.click(locate);
    act(() => watchPosition.mock.calls[0]![0]({ coords: { latitude: 28.5, longitude: -81.4, accuracy: 20 } }));
    const button = screen.getByRole('button', { name });
    button.focus();
    fireEvent.click(button);
    expect(locate).toHaveFocus();
  });

  it.each(['Try again', 'Dismiss'])('%s on a failed location moves focus to Show my location', async (name) => {
    await renderReadyMap();
    const locate = screen.getByRole('button', { name: 'Show my location' });
    fireEvent.click(locate);
    act(() => watchPosition.mock.calls[0]![1]({ code: 1 }));
    const button = screen.getByRole('button', { name });
    button.focus();
    fireEvent.click(button);
    expect(locate).toHaveFocus();
  });
});

describe('useStageMarkers place selection', () => {
  class FakeMarker {
    element: HTMLElement;
    popup = false;
    constructor(opts: { element: HTMLElement }) {
      this.element = opts.element;
    }
    setLngLat() {
      return this;
    }
    setPopup() {
      this.popup = true;
      return this;
    }
    addTo() {
      return this;
    }
  }

  function setup(onSelectPlace?: (pin: unknown) => void) {
    const mapRef = { current: {} } as unknown as MapRefObject;
    const glRef = { current: { Marker: FakeMarker } } as unknown as GlRefObject;
    const markersRef = { current: [] as GlMarker[] };
    renderHook(() =>
      useStageMarkers(mapRef, glRef, 'ready', [STAGE_PIN] as never, 's1', markersRef, onSelectPlace as never),
    );
    return markersRef.current[0] as unknown as FakeMarker;
  }

  it('calls the callback on click and Enter, with no popup', () => {
    const onSelect = vi.fn();
    const marker = setup(onSelect);
    marker.element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    marker.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(onSelect).toHaveBeenCalledTimes(2);
    expect(onSelect).toHaveBeenCalledWith(STAGE_PIN);
    expect(marker.popup).toBe(false);
  });

  it('adds no click listener without a callback, so taps reach the map', () => {
    const marker = setup();
    const parentClick = vi.fn();
    const parent = document.createElement('div');
    parent.addEventListener('click', parentClick);
    parent.appendChild(marker.element);
    marker.element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(parentClick).toHaveBeenCalledTimes(1);
  });
});

describe('useAmenityMarkers keyboard order', () => {
  it('keeps amenity markers keyboard focusable', () => {
    const made: HTMLElement[] = [];
    class FakeMarker {
      constructor(opts: { element: HTMLElement }) {
        made.push(opts.element);
      }
      setLngLat() {
        return this;
      }
      addTo() {
        return this;
      }
    }
    const mapRef = { current: { getZoom: () => 15, on: vi.fn(), off: vi.fn() } } as unknown as MapRefObject;
    const glRef = { current: { Marker: FakeMarker } } as unknown as GlRefObject;
    const markersRef = { current: [] as GlMarker[] };
    renderHook(() =>
      useAmenityMarkers(mapRef, glRef, 'ready', [amenity('a1', 'water', 'Water')] as never, 'a1', markersRef, vi.fn() as never),
    );
    expect(made[0]!.getAttribute('tabindex')).toBe('0');
    expect(made[0]!.getAttribute('role')).toBe('button');
  });

});

describe('CrewMap amenity chips', () => {
  beforeEach(() => {
    stubGeolocation();
    extractAmenityPins.mockReturnValue([
      amenity('f1', 'food', 'Tacos'),
      amenity('w1', 'water', 'Tap'),
      amenity('m1', 'medical', 'First aid'),
    ]);
  });
  afterEach(() => act(() => useFestivalStore.setState({ currentFestival: null })));

  const FIRST_AID = 'Medical: First aid';
  const chip = (name: string) => screen.getByRole('button', { name });
  /** Labels of the amenity markers that `action` left on the map; it must change the drawn set. */
  function drawnAfter(action: () => void) {
    markerElements.length = 0;
    action();
    return drawn();
  }
  const drawn = () =>
    markerElements.filter((el) => el.classList.contains('festie-amenity-marker')).map((el) => el.getAttribute('aria-label'));

  it('draws only first aid until a type is chosen, then one type at a time', async () => {
    await renderReadyMap();
    expect(drawn()).toEqual([FIRST_AID]);
    expect(drawnAfter(() => fireEvent.click(chip('Show Food on map')))).toEqual(['Food: Tacos', FIRST_AID]);
    expect(chip('Show Food on map')).toHaveAttribute('aria-pressed', 'true');
    expect(drawnAfter(() => fireEvent.click(chip('Show the way to the nearest water')))).toEqual(['Water: Tap', FIRST_AID]);
    expect(chip('Show Food on map')).toHaveAttribute('aria-pressed', 'false');
    expect(drawnAfter(() => fireEvent.click(chip('Show Food on map')))).toEqual(['Food: Tacos', FIRST_AID]);
    expect(drawnAfter(() => fireEvent.click(chip('Show Food on map')))).toEqual([FIRST_AID]);
  });

  it('shows the type at once and keeps it on a second tap when location is refused', async () => {
    await renderReadyMap();
    expect(drawnAfter(() => fireEvent.click(chip('Show the way to the nearest water')))).toContain('Water: Tap');
    act(() => watchPosition.mock.calls[0]![1]({ code: 1 }));
    fireEvent.click(chip('Show the way to the nearest water'));
    expect(chip('Show the way to the nearest water')).toHaveAttribute('aria-pressed', 'true');
    expect(watchPosition).toHaveBeenCalledTimes(2);
  });

  it('drops a Nearest tap still waiting for a fix when another type is chosen', async () => {
    await renderReadyMap();
    fireEvent.click(chip('Show the way to the nearest water'));
    fireEvent.click(chip('Show Food on map'));
    act(() => watchPosition.mock.calls[0]![0]({ coords: { latitude: 28.5, longitude: -81.4, accuracy: 20 } }));
    expect(screen.queryByRole('button', { name: 'Stop showing the way' })).toBeNull();
    expect(chip('Show Food on map')).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps the route on a second tap and clears the type when the way bar closes', async () => {
    await renderReadyMap();
    fireEvent.click(chip('Show the way to the nearest water'));
    act(() => watchPosition.mock.calls[0]![0]({ coords: { latitude: 28.5, longitude: -81.4, accuracy: 20 } }));
    fireEvent.click(chip('Show the way to the nearest water'));
    expect(chip('Show the way to the nearest water')).toHaveAttribute('aria-pressed', 'true');
    expect(drawnAfter(() => fireEvent.click(chip('Stop showing the way')))).toEqual([FIRST_AID]);
    expect(chip('Show the way to the nearest water')).toHaveAttribute('aria-pressed', 'false');
  });

  it('starts the route again on one tap after another marker ended it', async () => {
    extractStagePins.mockReturnValue([STAGE_PIN]);
    await renderReadyMap();
    const stage = markerElements.find((el) => el.getAttribute('aria-label')?.includes('Mainstage'))!;
    const medical = chip('Show the way to the nearest medical');
    fireEvent.click(medical);
    act(() => watchPosition.mock.calls[0]![0]({ coords: { latitude: 28.5, longitude: -81.4, accuracy: 20 } }));
    expect(chip('Stop showing the way')).toBeInTheDocument();
    act(() => stage.click());
    fireEvent.click(chip('Close'));
    expect(screen.queryByRole('button', { name: 'Stop showing the way' })).toBeNull();
    fireEvent.click(medical);
    expect(chip('Stop showing the way')).toBeInTheDocument();
    expect(medical).toHaveAttribute('aria-pressed', 'true');
  });

  it('asks for location again on one tap after the location notice was dismissed', async () => {
    await renderReadyMap();
    const water = chip('Show the way to the nearest water');
    fireEvent.click(water);
    act(() => watchPosition.mock.calls[0]![1]({ code: 1 }));
    fireEvent.click(chip('Dismiss'));
    fireEvent.click(water);
    expect(watchPosition).toHaveBeenCalledTimes(2);
    expect(water).toHaveAttribute('aria-pressed', 'true');
  });

  it('chooses nothing when the tapped type is not mapped', async () => {
    await renderReadyMap();
    fireEvent.click(chip('Show the way to the nearest restroom'));
    expect(chip('Show the way to the nearest restroom')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getAllByText('No restrooms are mapped. Ask any staff member.')[0]).toBeInTheDocument();
  });

  it('draws every pin and no chip row while authoring', async () => {
    await renderReadyMap({ authoring: true });
    expect(drawn()).toEqual(['Food: Tacos', 'Water: Tap', FIRST_AID]);
    expect(screen.queryByRole('group', { name: 'Filter amenities by category' })).toBeNull();
  });

  it('only filters on an archived festival, and never starts a route', async () => {
    useFestivalStore.setState({ currentFestival: { id: 'f1', archivedAt: '2026-12-01T00:00:00.000Z' } as never });
    await renderReadyMap();
    expect(screen.queryByRole('button', { name: /nearest|Restrooms/ })).toBeNull();
    expect(drawnAfter(() => fireEvent.click(chip('Show Water on map')))).toEqual(['Water: Tap', FIRST_AID]);
    expect(watchPosition).not.toHaveBeenCalled();
  });

  it('draws the type icon as an svg path on markers and chips, with no emoji', async () => {
    await renderReadyMap();
    const marker = markerElements.find((el) => el.classList.contains('festie-amenity-marker'))!;
    expect(marker.querySelector('svg path')!.getAttribute('d')).toBe(amenityIconPath('medical'));
    expect(marker.textContent).toBe('');
    expect(chip('Show Food on map').querySelector('svg path')!.getAttribute('d')).toBe(amenityIconPath('food'));
    expect(chip('Show Food on map').textContent).toBe('Food');
  });
});

describe('usePeerMarkers near-stage label', () => {
  class FakeMarker {
    element: HTMLElement;
    constructor(opts: { element: HTMLElement }) {
      this.element = opts.element;
    }
    setLngLat() {
      return this;
    }
    setPopup() {
      return this;
    }
    addTo() {
      return this;
    }
    remove() {}
    togglePopup() {}
  }
  class FakePopup {
    setDOMContent() {
      return this;
    }
  }
  const peer: PeerLocation = {
    crewId: 'c1',
    userId: 'u1',
    username: 'Ana',
    lat: 41.88,
    lng: -87.62,
    serverAt: new Date().toISOString(),
  } as PeerLocation;

  function labelWithStageAt(dLat: number): string {
    const mapRef = { current: {} } as unknown as MapRefObject;
    const glRef = { current: { Marker: FakeMarker, Popup: FakePopup } } as unknown as GlRefObject;
    const markersRef = { current: [] as GlMarker[] };
    const stage = { id: 's1', kind: 'stage', label: 'Main Stage', sublabel: '', latitude: 41.88 + dLat, longitude: -87.62 };
    renderHook(() =>
      usePeerMarkers(mapRef, glRef, 'ready', [peer], 'k', [stage] as never, 's1', markersRef, vi.fn()),
    );
    return (markersRef.current[0] as unknown as FakeMarker).element.getAttribute('aria-label') ?? '';
  }

  it('adds near Main Stage within 150 m', () => {
    expect(labelWithStageAt(0.0009)).toContain('near Main Stage'); // ~100 m
  });

  it('omits it at 200 m', () => {
    expect(labelWithStageAt(0.0018)).not.toContain('near Main Stage'); // ~200 m
  });

  it('keeps the same marker element across fixes so focus and the open popup survive', () => {
    const els: HTMLElement[] = [];
    const removed: number[] = [];
    class TrackMarker extends FakeMarker {
      constructor(opts: { element: HTMLElement }) {
        super(opts);
        els.push(opts.element);
      }
      remove() {
        removed.push(1);
      }
    }
    const mapRef = { current: {} } as unknown as MapRefObject;
    const glRef = { current: { Marker: TrackMarker, Popup: FakePopup } } as unknown as GlRefObject;
    const markersRef = { current: [] as GlMarker[] };
    const { rerender } = renderHook(
      ({ p, key }: { p: PeerLocation; key: string }) =>
        usePeerMarkers(mapRef, glRef, 'ready', [p], key, [], 's', markersRef, vi.fn()),
      { initialProps: { p: peer, key: 'a' } },
    );
    els[0]!.focus();
    rerender({ p: { ...peer, lat: 41.9 }, key: 'b' });
    expect(els).toHaveLength(1);
    expect(removed).toHaveLength(0);
    expect(markersRef.current).toHaveLength(1);
    rerender({ p: { ...peer, userId: 'u2' }, key: 'c' });
    expect(els).toHaveLength(2);
    expect(removed).toHaveLength(1);
  });
});
