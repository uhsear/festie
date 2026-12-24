import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { farNoticeDistanceM, nearestStep, nearestTarget } from '@festie/shared/utils';
import { read } from './read-source';

// There is no React renderer in this node harness, and a source-text check would pass a fix that
// clears the pending tap too late. So this runs OfflineMap's own Find me and Nearest blocks on a
// minimal hook host: effects run in order after a render and see that render's values, as in React.
const src = read('components/OfflineMap.tsx');

function between(from: string, to: string): string {
  const start = src.indexOf(from);
  expect(start, `marker not found: ${from}`).toBeGreaterThanOrEqual(0);
  const end = src.indexOf(to, start);
  expect(end, `marker not found: ${to}`).toBeGreaterThan(start);
  return src.slice(start, end);
}

const blocks = ts.transpileModule(
  between('const runNearest = useCallback(', 'const allPins = useMemo') +
    between('const showFestival = useCallback(', "// Show the user's own position in the document") +
    between('// The far notice says the map stays at the festival', 'const loadFailed ='),
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
).outputText;

interface Fix {
  latitude: number;
  longitude: number;
  accuracyM: number | null;
}
interface View {
  recenterToMe: () => void;
  runNearest: (type: string) => void;
  farNoticeM: number | null;
  pursue: { id: string } | null;
  setPlace: (place: object | null) => void;
  setPursue: (target: object | null) => void;
}

const VENUE = { latitude: 28.5, longitude: -81.4 };
const MEDICAL = { id: 'med', kind: 'amenity', label: 'First aid', amenityType: 'medical', latitude: 28.501, longitude: -81.401 };

function mountMap() {
  const states: unknown[] = [];
  const effects: unknown[][] = [];
  const flights: [number, number][] = [];
  let selfCoord: Fix | null = null;
  const props = { interactive: true, cameraAway: false, festivalId: 'f1' };
  let dirty = false;

  const run = new Function(
    'useState', 'useEffect', 'useCallback', 'selfCoord', 'camera', 'amenityPins', 'flyTo', 'locate',
    'nearestStep', 'nearestTarget', 'farNoticeDistanceM', 'webRef',
    'interactive', 'cameraAway', 'festivalId',
    `const [pendingRecenter, setPendingRecenter] = useState(false);
     const [farNoticeM, setFarNoticeM] = useState(null);
     const [pursue, setPursue] = useState(null);
     const [place, setPlace] = useState(null);
     const [pendingNearest, setPendingNearest] = useState(null);
     const [, setNearestNotice] = useState(null);
     ${blocks}
     return { recenterToMe, runNearest, farNoticeM, pursue, setPlace, setPursue };`,
  );

  const render = (): View => {
    let view: View;
    do {
      dirty = false;
      let stateAt = 0;
      let effectAt = 0;
      const due: (() => void)[] = [];
      view = run(
        (initial: unknown) => {
          const i = stateAt++;
          if (!(i in states)) states[i] = initial;
          const set = (next: unknown) => {
            const value = typeof next === 'function' ? next(states[i]) : next;
            if (value !== states[i]) dirty = true;
            states[i] = value;
          };
          return [states[i], set];
        },
        (fn: () => void, deps: unknown[]) => {
          const i = effectAt++;
          if (!effects[i] || deps.some((d, n) => d !== effects[i]![n])) due.push(fn);
          effects[i] = deps;
        },
        (fn: unknown) => fn,
        selfCoord,
        { center: VENUE, bounds: null },
        [MEDICAL],
        (longitude: number, latitude: number) => flights.push([longitude, latitude]),
        () => {},
        nearestStep,
        nearestTarget,
        farNoticeDistanceM,
        { current: null },
        props.interactive,
        props.cameraAway,
        props.festivalId,
      ) as View;
      for (const fn of due) fn();
    } while (dirty);
    return view;
  };

  return {
    flights,
    act: (fn: (view: View) => void) => {
      fn(render());
      return render();
    },
    deliverFix: (fix: Fix) => {
      selfCoord = fix;
      return render();
    },
    setProps: (next: Partial<typeof props>) => {
      Object.assign(props, next);
      return render();
    },
  };
}

const HERE: Fix = { latitude: 28.502, longitude: -81.402, accuracyM: 20 };

describe('taps waiting for the first GPS fix', () => {
  it('Find me then Nearest ends on the amenity the bar points at', () => {
    const map = mountMap();
    map.act((v) => v.recenterToMe());
    map.act((v) => v.runNearest('medical'));
    const view = map.deliverFix(HERE);
    expect(map.flights).toEqual([[MEDICAL.longitude, MEDICAL.latitude]]);
    expect(view.pursue?.id).toBe('amenity:med');
  });

  it('Nearest then Find me ends on the user, with no way bar', () => {
    const map = mountMap();
    map.act((v) => v.runNearest('medical'));
    map.act((v) => v.recenterToMe());
    const view = map.deliverFix(HERE);
    expect(map.flights).toEqual([[HERE.longitude, HERE.latitude]]);
    expect(view.pursue).toBeNull();
  });
});

describe('far-from-festival notice', () => {
  const away = (accuracyM: number | null): Fix => ({ latitude: VENUE.latitude + 0.0404, longitude: VENUE.longitude, accuracyM });

  it('shows for a sharp far fix and not for one whose error radius covers the distance', () => {
    const sharp = mountMap();
    sharp.act((v) => v.recenterToMe());
    expect(sharp.deliverFix(away(20)).farNoticeM).toBeGreaterThan(4400);

    const coarse = mountMap();
    coarse.act((v) => v.recenterToMe());
    expect(coarse.deliverFix(away(6000)).farNoticeM).toBeNull();
  });

  it('frames the festival, never the empty map around a far user, and keeps the notice', () => {
    const map = mountMap();
    map.act((v) => v.recenterToMe());
    map.deliverFix(away(20));
    const view = map.act((v) => v.recenterToMe());
    expect(map.flights).toEqual([[VENUE.longitude, VENUE.latitude], [VENUE.longitude, VENUE.latitude]]);
    expect(view.farNoticeM).toBeGreaterThan(4400);
  });

  it('clears a shown notice when the next fix is coarse', () => {
    const map = mountMap();
    map.act((v) => v.recenterToMe());
    map.deliverFix(away(20));
    expect(map.deliverFix(away(6000)).farNoticeM).toBeNull();
  });

  const farAway = () => {
    const map = mountMap();
    map.act((v) => v.recenterToMe());
    expect(map.deliverFix(away(20)).farNoticeM).not.toBeNull();
    return map;
  };

  it.each(['setPlace', 'setPursue'] as const)('does not come back when what %s opened closes', (open) => {
    const map = farAway();
    map.act((v) => v[open]({ id: 'x' }));
    expect(map.act((v) => v[open](null)).farNoticeM).toBeNull();
  });

  it('does not come back when placement ends', () => {
    const map = farAway();
    map.setProps({ interactive: false });
    expect(map.setProps({ interactive: true }).farNoticeM).toBeNull();
  });

  it('ends when the map leaves the festival, and a new tap there shows it again', () => {
    const map = farAway();
    expect(map.setProps({ cameraAway: true }).farNoticeM).toBeNull();
    expect(map.act((v) => v.recenterToMe()).farNoticeM).not.toBeNull();
    expect(map.setProps({ cameraAway: false }).farNoticeM).not.toBeNull();
  });

  it('ends with the festival it was about', () => {
    expect(farAway().setProps({ festivalId: 'f2' }).farNoticeM).toBeNull();
  });

  it('stores the accuracy with the coordinate from both the seed and the watch', () => {
    const start = between('const enableLocation = useCallback', 'const retryLocation');
    expect(start.match(/const \{ latitude, longitude, accuracy \} = pos\.coords;/g)).toHaveLength(2);
    expect(start.match(/setSelfCoord\(\{ latitude, longitude, accuracyM: accuracy \}\)/g)).toHaveLength(2);
  });
});
