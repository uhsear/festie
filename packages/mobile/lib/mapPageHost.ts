/**
 * mapPageHost — the page side of the bridge. It runs INSIDE the WebView document and never in the app, so no app file
 * may import it: scripts/vendor-map-page.mjs bundles it with the shared map page into vendor/mapPage.ts. Run that
 * script after each change here.
 *
 * It answers `mapPageScript` (lib/webviewBridge.ts), hosts `mountMap`, and holds what only the phone needs: the zoom
 * buttons, and the organizer's placement with its old calls (`__festieSetPlacement`, `__festieSetAuthoring`,
 * `__festieSetDraftPoints`).
 */
import type { GlMarker } from '@festie/shared/map/mapGl';
import { mountMap, type FestivalMapPage, type GlLibrary, type GlMap, type MapPageOptions } from '@festie/shared/map/mapPage';
import type { Coord } from '@festie/shared/utils/geo';
import { MAP_INK } from '@festie/shared/utils/mapStyle';
import type { AuthoringMode, MapPageCalls, MapPageStart } from './webviewBridge';

/** Closer than this the drawn plan is only a blur. An organizer may go closer to place a pin. */
const CREW_MAX_ZOOM = 19;
const EDITOR_MAX_ZOOM = 22;

interface PhoneLibrary extends GlLibrary {
  Map: new (options: { container: HTMLElement }) => GlMap & { setMaxZoom(zoom: number): unknown };
  NavigationControl: new (options: { showCompass: boolean }) => object;
}
type PhoneMap = InstanceType<PhoneLibrary['Map']>;

/** Starts to take calls at once, and returns the function that takes MapLibre when it has loaded. */
export function openMapPage(
  post: (message: object) => void,
  config: Pick<MapPageOptions, 'ground' | 'exact'>,
): (library: PhoneLibrary) => void {
  let gl: PhoneLibrary | undefined;
  let first: MapPageStart | undefined;
  let page: FestivalMapPage | undefined;
  let marks: MapPageStart['marks'] | undefined;
  /** Calls that came before the map. */
  const waiting: ((page: FestivalMapPage) => void)[] = [];

  let placing = false;
  let mode: AuthoringMode = 'off';
  let drafts: readonly Coord[] = [];
  let dots: GlMarker[] = [];

  /** One bad call must not take the map away, so React Native ignores this reason. */
  const act = (on: FestivalMapPage, call: (page: FestivalMapPage) => void) => {
    try {
      call(on);
    } catch (error) {
      console.warn('Festival map:', error);
      post({ type: 'error', reason: 'call' });
    }
  };
  const run = (call: (page: FestivalMapPage) => void) => {
    if (page) act(page, call);
    else waiting.push(call);
  };
  const ground = (theme: MapPageStart['theme']) => {
    document.body.style.background = MAP_INK[theme].ground;
  };

  // ---------- placement: the next tap is a coordinate, not a mark

  const aim = () =>
    run(({ map }) => {
      map.getCanvas().style.cursor = placing ? 'crosshair' : '';
    });
  const place = ({ latitude, longitude }: Coord) => {
    // A zone and a drawn plan need a tap for each corner. Everything else takes one, so a stray tap creates nothing.
    if (mode !== 'zone' && mode !== 'siteplan') placing = false;
    aim();
    post({ type: 'map-longpress', longitude, latitude });
  };
  /** Where a mark is: `stage:main`, `place:w3`, `meet:m1`, `peer:u1` or `sos:u1`. */
  const pointOf = (mark: string): Coord | undefined => {
    if (!marks) return undefined;
    const { stages, places, meets, friends, sos } = marks;
    const id = mark.slice(mark.indexOf(':') + 1);
    const kinds: Record<string, readonly (Coord & { id: string })[]> = { stage: stages, place: places, meet: meets, peer: friends, sos };
    return kinds[mark.slice(0, mark.indexOf(':'))]?.find((m) => m.id === id);
  };
  const drawDrafts = () =>
    run(({ map }) => {
      for (const dot of dots) dot.remove();
      dots = drafts.map(({ latitude, longitude }) => {
        const element = document.createElement('div');
        element.className = 'festie-draft-dot';
        element.setAttribute('aria-hidden', 'true');
        return new gl!.Marker({ element, anchor: 'center' }).setLngLat([longitude, latitude]).addTo(map);
      });
    });

  // ---------- the map

  const mount = () => {
    if (!gl || !first || page) return;
    try {
      page = mountMap({
        root: document.getElementById('map')!,
        gl,
        ...config,
        ...first,
        onTap: (at) => {
          if (placing) place(at);
          else return mode !== 'off';
          return true;
        },
        onPick: (ids, kind) => {
          // A screen reader opens the mark that it is on, without a point on the map: then the mark is the point.
          const at = placing && pointOf(ids[0]!);
          if (at) place(at);
          else if (!placing && mode === 'off') post({ type: 'pick', ids, kind });
        },
        onEmpty: () => post({ type: 'empty' }),
        onAway: (away) => post({ type: 'away', away }),
        onStreets: (on) => post({ type: 'streets', on }),
        onDrawn: () => post({ type: 'drawn' }),
      });
      page.map.addControl(new gl.NavigationControl({ showCompass: false }), 'bottom-left');
    } catch (error) {
      console.warn('Festival map:', error);
      post({ type: 'error', reason: 'init-throw' });
      return;
    }
    for (const call of waiting.splice(0)) act(page, call);
  };

  const calls: MapPageCalls = {
    start: (input) => {
      first = input;
      ({ marks } = input);
      ground(input.theme);
      mount();
    },
    set: (change, covers) => {
      if (marks) marks = { ...marks, ...change };
      run((p) => p.set(change, covers));
    },
    live: (people) => calls.set(people),
    covers: (boxes) => run((p) => p.covers(boxes)),
    setLook: (theme, textScale) => {
      ground(theme);
      run((p) => p.setLook(theme, textScale));
    },
    heading: (degrees) => run((p) => p.heading(degrees)),
    lowPower: (on) => run((p) => p.lowPower(on)),
    credit: (at) => run((p) => p.credit(at)),
    show: (frame, opening) => run((p) => p.show(frame, opening)),
    goHome: (home, opening) => run((p) => p.goHome(home, opening)),
    keepView: () => run((p) => p.keepView()),
    back: () => run((p) => p.back()),
    retry: () => run((p) => p.retry()),
    focus: (id) => run((p) => p.focus(id)),
    zoomButtons: (on) => {
      document.body.classList.toggle('festie-zoom-buttons', on);
    },
  };
  Object.assign(window, {
    __festie: calls,
    __festieSetPlacement: (on: boolean) => {
      placing = !!on;
      aim();
      post({ type: 'placement', on: placing });
    },
    __festieSetAuthoring: (next: AuthoringMode) => {
      mode = next;
      // The end of a target must not pull a close view back out.
      run(({ map }) => {
        (map as PhoneMap).setMaxZoom(mode === 'off' ? Math.max(CREW_MAX_ZOOM, map.getZoom()) : EDITOR_MAX_ZOOM);
      });
    },
    __festieSetDraftPoints: (points: readonly Coord[]) => {
      drafts = points;
      drawDrafts();
    },
  });
  post({ type: 'ready' });

  return (library) => {
    gl = library;
    mount();
  };
}
