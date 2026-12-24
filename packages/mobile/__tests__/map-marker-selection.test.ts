// There is no React renderer in this node harness, so this runs OfflineMap's own blocks on a minimal hook
// host (as map-pending-fix.test.ts does) and records what the component sends to the map document.
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { findMapPin, mapPlaceRef, placeFromPin, placeTarget, type MapPin, type MapPlace } from '@festie/shared/utils';
import { durationSpatial } from '@festie/shared/tokens';
import { safeJsonForScript } from '../lib/webviewBridge';
import { read } from './read-source';

const src = read('components/OfflineMap.tsx');

function between(from: string, to: string): string {
  const start = src.indexOf(from);
  expect(start, `marker not found: ${from}`).toBeGreaterThanOrEqual(0);
  const end = src.indexOf(to, start);
  expect(end, `marker not found: ${to}`).toBeGreaterThan(start);
  return src.slice(start, end);
}

const blocks = ts.transpileModule(
  between('const pursueId = ', 'const pursueName') +
    between('const selectPin = useCallback(', '// Leaving the interactive map') +
    between('const selectedArgs = ', '// Push zone polygons') +
    between('const sosFlightAtRef = ', '// Toggle placement mode in the WebView'),
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
).outputText;

interface Props {
  docGen: number;
  focusPinId: string | null;
  sosList: { userId: string; position: { lat: number; lng: number } }[];
  allPins: MapPin[];
}
interface View {
  place: MapPlace | null;
  cardSeq: number;
  selectPin: (pin: MapPin) => void;
  setPlace: (place: MapPlace | null) => void;
  setPursue: (target: unknown) => void;
  revealPlace: (e: { nativeEvent: { layout: { y: number; height: number } } }) => void;
}

const STAGE: MapPin = { id: 'main', kind: 'stage', label: 'Main', latitude: 28.5, longitude: -81.4 };
const WATER: MapPin = { id: 'tap', kind: 'amenity', label: 'Water', amenityType: 'water', latitude: 28.6, longitude: -81.3 };
const MEET: MapPin = { id: 'mp1', kind: 'meeting-point', label: 'Totem', latitude: 28.7, longitude: -81.2 };

function mountMap(initial: Partial<Props> = {}) {
  let props: Props = { docGen: 1, focusPinId: null, sosList: [], allPins: [STAGE, WATER, MEET], ...initial };
  const states: unknown[] = [];
  const refs: { current: unknown }[] = [];
  const effects: unknown[][] = [];
  const sent: string[] = [];
  const clock = { now: 1_000_000 };
  let dirty = false;
  const run = new Function(
    'useState', 'useEffect', 'useMemo', 'useCallback', 'useRef', 'props', 'webRef', 'stagePins', 'Date',
    'mapPlaceRef', 'placeFromPin', 'safeJsonForScript', 'durationSpatial', 'findMapPin',
    `const { docGen, focusPinId, sosList, allPins } = props;
     const phase = 'map', onFocusHandled = undefined, framedSosRef = useRef(new Set());
     const [place, setPlace] = useState(null);
     const [cardSeq, setCardSeq] = useState(0);
     const [pursue, setPursue] = useState(null);
     const setNearestNotice = () => {}, setPendingNearest = () => {}, setPendingRecenter = () => {};
     ${blocks}
     return { place, cardSeq, selectPin, setPlace, setPursue, revealPlace };`,
  );
  const render = (): View => {
    let view: View;
    do {
      dirty = false;
      let stateAt = 0;
      let refAt = 0;
      let effectAt = 0;
      const due: (() => void)[] = [];
      view = run(
        (first: unknown) => {
          const i = stateAt++;
          if (!(i in states)) states[i] = first;
          return [states[i], (next: unknown) => {
            const value = typeof next === 'function' ? next(states[i]) : next;
            if (value !== states[i]) dirty = true;
            states[i] = value;
          }];
        },
        (fn: () => void, deps: unknown[]) => {
          const i = effectAt++;
          if (!effects[i] || deps.some((d, n) => d !== effects[i]![n])) due.push(fn);
          effects[i] = deps;
        },
        (fn: () => unknown) => fn(),
        (fn: unknown) => fn,
        (first: unknown) => (refs[refAt++] ??= { current: first }),
        props,
        { current: { injectJavaScript: (js: string) => sent.push(js.replace(/^window\.\w+ && window\.__festie|; true;$/g, '')) } },
        [STAGE],
        { now: () => clock.now },
        mapPlaceRef, placeFromPin, safeJsonForScript, durationSpatial, findMapPin,
      ) as View;
      for (const fn of due) fn();
    } while (dirty);
    return view;
  };
  render();
  return {
    clock,
    act: (fn: (view: View) => void) => {
      fn(render());
      return render();
    },
    update: (next: Partial<Props>) => {
      props = { ...props, ...next };
      return render();
    },
    /** What was sent to the document since the last call. */
    take: () => sent.splice(0),
  };
}

const layout = (height: number) => ({ nativeEvent: { layout: { y: 12, height } } });

describe('the ring on the chosen place', () => {
  it('stays from the card to the way bar, and goes when the bar closes', () => {
    const map = mountMap();
    expect(map.take()).toEqual(['SetSelected(null, null)']);
    const open = map.act((v) => v.selectPin(WATER));
    expect(map.take()).toEqual(['SetSelected("amenity", "tap")']);
    map.act((v) => {
      v.setPursue(placeTarget(open.place!));
      v.setPlace(null);
    });
    expect(map.take()).toEqual([]);
    map.act((v) => v.setPursue(null));
    expect(map.take()).toEqual(['SetSelected(null, null)']);
  });

  it('marks a Nearest target, never a person or an SOS', () => {
    const map = mountMap();
    map.take();
    map.act((v) => v.setPursue({ id: 'amenity:tap' }));
    expect(map.take()).toEqual(['SetSelected("amenity", "tap")']);
    map.act((v) => v.setPursue({ id: 'sos:u1' }));
    expect(map.take()).toEqual(['SetSelected(null, null)']);
  });

  it('is sent again to a reloaded document', () => {
    const map = mountMap();
    map.act((v) => v.selectPin(STAGE));
    map.take();
    map.update({ docGen: 2 });
    expect(map.take()).toEqual(['SetSelected("stage", "main")']);
  });
});

describe('the camera when a card opens', () => {
  it('reveals once per opened card, not on each later layout of it', () => {
    const map = mountMap();
    map.act((v) => v.selectPin(WATER));
    map.take();
    map.act((v) => v.revealPlace(layout(200)));
    expect(map.take()).toEqual(['Reveal(-81.3, 28.6, 212, null)']);
    map.act((v) => v.revealPlace(layout(240)));
    expect(map.take()).toEqual([]);
    const before = map.act(() => {}).cardSeq;
    const after = map.act((v) => v.selectPin(STAGE));
    // A new key mounts a new slot, so a card of the same height still reports its layout.
    expect(after.cardSeq).toBe(before + 1);
    map.take();
    map.act((v) => v.revealPlace(layout(200)));
    // The stage's name stands above its point: 24 more than the card's lower edge.
    expect(map.take()).toEqual(['Reveal(-81.4, 28.5, 236, null)']);
    expect(src).toContain('<View key={cardSeq} style={styles.topSlot} pointerEvents="box-none" onLayout={revealPlace}>');
  });

  it('keeps room above the tab bar for a meeting point, whose name hangs below its point', () => {
    const map = mountMap();
    map.act((v) => v.selectPin(MEET));
    map.take();
    map.act((v) => v.revealPlace(layout(200)));
    expect(map.take()).toEqual(['Reveal(-81.2, 28.7, 212, null, 40)']);
  });

  it('opens a stage from another screen with one move at zoom 17, and the next card at the current zoom', () => {
    const map = mountMap({ focusPinId: 'main' });
    expect(map.take()).toEqual(['SetSelected(null, null)', 'SetSelected("stage", "main")']);
    map.act((v) => v.revealPlace(layout(200)));
    expect(map.take()).toEqual(['Reveal(-81.4, 28.5, 236, 17)']);
    map.act((v) => v.selectPin(WATER));
    map.take();
    map.act((v) => v.revealPlace(layout(200)));
    expect(map.take()).toEqual(['Reveal(-81.3, 28.6, 212, null)']);
  });

  it('never cuts an SOS flight short', () => {
    const map = mountMap();
    map.act((v) => v.selectPin(WATER));
    map.update({ sosList: [{ userId: 'u1', position: { lat: 28.55, lng: -81.35 } }] });
    map.take();
    map.act((v) => v.revealPlace(layout(200)));
    expect(map.take()).toEqual([]);
    map.clock.now += durationSpatial.slow;
    map.act((v) => v.selectPin(STAGE));
    map.take();
    map.act((v) => v.revealPlace(layout(200)));
    expect(map.take()).toHaveLength(1);
  });
});

describe('an open card when its pin changes', () => {
  it('follows a rename and a move without moving the camera again, and closes when the pin goes', () => {
    const map = mountMap();
    const opened = map.act((v) => v.selectPin(MEET));
    map.act((v) => v.revealPlace(layout(200)));
    map.take();
    const moved = map.update({ allPins: [STAGE, WATER, { ...MEET, label: 'Gate', latitude: 28.8, longitude: -81.1 }] });
    expect(placeTarget(moved.place!)).toMatchObject({ label: 'Gate', coord: { latitude: 28.8, longitude: -81.1 } });
    expect(moved.cardSeq).toBe(opened.cardSeq);
    map.act((v) => v.revealPlace(layout(200)));
    expect(map.take()).toEqual([]);
    expect(map.update({ allPins: [STAGE, WATER] }).place).toBeNull();
  });
});
