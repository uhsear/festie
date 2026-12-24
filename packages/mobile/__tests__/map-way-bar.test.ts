// There is no React renderer in this node harness, so these run OfflineMap's own JSX and effects with stub state.
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { FIND_FRIEND_COPY } from '@festie/shared/constants';
import { haversineDistance } from '@festie/shared/utils';
import { read } from './read-source';

const src = read('components/OfflineMap.tsx');

function between(from: string, to: string): string {
  const start = src.indexOf(from);
  expect(start, `marker not found: ${from}`).toBeGreaterThanOrEqual(0);
  const end = src.indexOf(to, start);
  expect(end, `marker not found: ${to}`).toBeGreaterThan(start);
  return src.slice(start, end);
}

interface El {
  type: unknown;
  props: Record<string, unknown>;
  children: unknown[];
}
const React = {
  Fragment: 'Fragment',
  createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): El => ({ type, props: props ?? {}, children }),
};
/** Every element and string under a node, in drawing order. */
const flat = (node: unknown): (El | string)[] =>
  Array.isArray(node)
    ? node.flatMap(flat)
    : typeof node === 'string'
      ? [node]
      : node && typeof node === 'object'
        ? [node as El, ...flat((node as El).children)]
        : [];
const named = (node: unknown, type: string) => flat(node).filter((n): n is El => typeof n !== 'string' && n.type === type);
const texts = (node: unknown) => flat(node).filter((n) => typeof n === 'string');

/** A style or token object whose every property reads as its own name. */
const names = (): unknown => new Proxy({}, { get: (_t, key) => String(key) });

/** Runs a slice of OfflineMap. A name that the scope lacks reads as undefined, or as its own name for a component. */
function run(code: string, scope: Record<string, unknown>, result: string): unknown {
  const js = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.React },
  }).outputText;
  const all = new Proxy({ React, styles: names(), ...scope } as Record<string, unknown>, {
    has: (_t, key) => typeof key === 'string',
    get: (target, key) => {
      if (typeof key !== 'string') return undefined;
      if (key in target) return target[key];
      return /^[A-Z][a-z]/.test(key) ? key : undefined;
    },
  });
  return new Function('scope', `with (scope) { ${js}; return ${result}; }`)(all);
}

describe('"Looking for you" in the way bar', () => {
  const nudge = (status: string, message: string | null) => {
    const useAnnounce = vi.fn();
    const scope = { useStyles: names, useNudge: () => ({ send: () => {}, status, message }), useAnnounce, FIND_FRIEND_COPY, MAX_FONT_SCALE: 1.4 };
    const tree = run(between('function PursueNudge(', 'function sosHasFix('), scope, "PursueNudge({ crewId: 'c', userId: 'u', name: 'Alex' })");
    return { note: named(tree, 'Text').at(-1)!, all: texts(tree), useAnnounce };
  };

  it('says what the button does, then puts the result in the same line', () => {
    expect(nudge('idle', null).all).toEqual([FIND_FRIEND_COPY.nudge, FIND_FRIEND_COPY.nudgeHint('Alex')]);
    expect(nudge('sent', FIND_FRIEND_COPY.nudgeSent('Alex')).all).toEqual([FIND_FRIEND_COPY.nudge, FIND_FRIEND_COPY.nudgeSent('Alex')]);
  });

  it('shows and speaks a failure', () => {
    const failed = nudge('error', FIND_FRIEND_COPY.nudgeOffline);
    expect(failed.note.children).toEqual([FIND_FRIEND_COPY.nudgeOffline]);
    expect(failed.note.props).toMatchObject({ accessibilityRole: 'alert', maxFontSizeMultiplier: 1.4 });
    expect(failed.useAnnounce).toHaveBeenCalledWith(FIND_FRIEND_COPY.nudgeOffline);
    expect(nudge('sent', 'Sent.').note.props.accessibilityRole).toBeUndefined();
  });

  it('speaks results only, never the hint that comes back after a retry or the cooldown', () => {
    const idle = nudge('idle', null);
    // A live region would read the returning hint to TalkBack, and would say each result twice.
    expect(idle.note.props.accessibilityLiveRegion).toBeUndefined();
    expect(idle.useAnnounce.mock.calls).toEqual([[null]]);
  });
});

describe('the top slot', () => {
  const slot = (state: Record<string, unknown>) => {
    const jsx = between('<View key={cardSeq} style={styles.topSlot}', '</>\n      ) : null}\n      </View>');
    const scope = {
      t: { iconSize: {}, colors: { accent: {}, text: {} } }, iconSize: {}, selfCoord: null, geoState: 'idle', authoringMode: 'off',
      onMapPress: () => {}, FIND_FRIEND_COPY, MAP_COPY: {}, Number,
      locationPromptCopy: () => 'Turn on location', PLACEMENT_HINT: 'Tap the map where you want to meet',
      ...state, interactive: !state.placing,
    };
    return run(`const tree = (${jsx});`, scope, 'tree') as El;
  };
  const peer = {
    liveTarget: { id: 'peer:u1', label: 'Alex', coord: { latitude: 28.5, longitude: -81.4 } },
    pursuedPeer: { crewId: 'c', userId: 'u1' },
  };
  const hints = (tree: El) => named(tree, 'View').filter((v) => v.props.style === 'mapHint');

  it('draws the nudge and its full-width line last in the bar', () => {
    const bar = named(slot(peer), 'View').find((v) => Array.isArray(v.props.style) && v.props.style[0] === 'pursueBar')!;
    const parts = bar.children.filter(Boolean) as El[];
    expect(parts.at(-1)!.type).toBe('PursueNudge');
    expect(parts.at(-1)!.props).toMatchObject({ crewId: 'c', userId: 'u1', name: 'Alex' });
  });

  it('shows the placement hint under an open way bar, and under the "stopped sharing" bar', () => {
    for (const bar of [peer, { peerGoneName: 'Alex' }]) {
      expect(hints(slot(bar))).toHaveLength(0);
      const placing = slot({ ...bar, placing: true });
      expect(hints(placing)).toHaveLength(1);
      expect(hints(placing)[0]!.props.pointerEvents).toBe('none');
      expect(placing.children.indexOf(hints(placing)[0]!)).toBe(1);
    }
  });

  it('shows the hint once on its own, and never in the organizer editor', () => {
    expect(hints(slot({ placing: true }))).toHaveLength(1);
    expect(hints(slot({ placing: true, authoringMode: 'stage' }))).toHaveLength(0);
    expect(hints(slot({ placing: true, onMapPress: undefined }))).toHaveLength(0);
  });
});

describe('way bar layout', () => {
  const style = (name: string) => between(`  ${name}: {`, '\n  },');

  it('gives the name and distance a wide column and lets the buttons wrap under it', () => {
    expect(style('pursueBarWrap')).toContain("flexWrap: 'wrap'");
    expect(style('pursueInfo')).toMatch(/flexGrow: 1,\s*flexShrink: 1,\s*flexBasis: 160,/);
    expect(style('pursueNote')).toContain("width: '100%'");
  });

  it('keeps the close button in the corner beside the name, whatever wraps', () => {
    expect(style('pursueCloseCorner')).toContain("position: 'absolute'");
    // The corner is reserved: 44 for the button, with a gap on both sides.
    expect(style('pursueBarWrap')).toContain('paddingRight: 44 + 2 * t.spacing[2]');
  });
});

describe('the offline list order', () => {
  const pin = (id: string, latitude: number) => ({ id, kind: 'amenity', label: id, amenityType: 'water', latitude, longitude: -81.4 });
  const amenityPins = [pin('far', 28.6), pin('near', 28.5)];
  const listed = (phase: string, selfCoord: object | null) => {
    const distance = vi.fn(haversineDistance);
    const scope = {
      phase, selfCoord, stagePins: [], amenityPins, haversineDistance: distance,
      useMemo: (fn: () => unknown) => fn(), useCallback: (fn: unknown) => fn,
    };
    const list = run(between('// Offline list order', '// Amenity rows grouped by category'), scope, 'listedAmenities') as { id: string }[];
    return { list, sorted: distance.mock.calls.length > 0 };
  };
  const me = { latitude: 28.49, longitude: -81.4 };

  it('is nearest first while the list shows, and is not sorted behind the map', () => {
    expect(listed('fallback', me).list.map((p) => p.id)).toEqual(['near', 'far']);
    expect(listed('fallback', null).list).toBe(amenityPins);
    expect(listed('map', me)).toEqual({ list: amenityPins, sorted: false });
  });
});

describe('what ends the way', () => {
  /** Runs a slice's effects as React would after a change of the named dependency, and returns the setPursue calls. */
  const pursueCalls = (code: string, scope: Record<string, unknown>, changed: unknown) => {
    const setPursue = vi.fn();
    const noop = () => {};
    const useEffect = (fn: () => void, deps: unknown[]) => { if (deps.includes(changed)) fn(); };
    run(code, { setPlace: noop, setPendingNearest: noop, setPendingRecenter: noop, setNearestNotice: noop, setChosenAmenity: noop, ...scope, setPursue, useEffect }, 'null');
    return setPursue.mock.calls;
  };

  it('a festival switch does, and arming placement does not', () => {
    const block = between('const festivalId = festival?.id;', '// The card and bar sit outside');
    const scope = { festival: { id: 'f2' }, interactive: false };
    expect(pursueCalls(block, scope, 'f2')).toEqual([[null]]);
    expect(pursueCalls(block, scope, false)).toEqual([]);
  });

  it('a cleared SOS does, so Android Back is not spent on a bar that is gone', () => {
    const block = between('// A cleared SOS ends its way', '// A peer target that stopped sharing');
    const after = (id: string, sosList: { userId: string; position?: null }[]) => {
      const pursue = { id };
      return pursueCalls(block, { pursue, sosList }, pursue);
    };
    expect(after('sos:u1', [{ userId: 'u2' }])).toEqual([[null]]);
    // Still raised, but re-sent without a position: its fix can still arrive.
    expect(after('sos:u1', [{ userId: 'u1', position: null }])).toEqual([]);
    expect(after('peer:u1', [])).toEqual([]);
    expect(after('amenity:tap', [])).toEqual([]);
  });
});
