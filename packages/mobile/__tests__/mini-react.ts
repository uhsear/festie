/**
 * A small React for this node harness, which has no renderer: it runs one hook, or one component as a function, in the
 * order of React. Children are not rendered, so a test reads the elements that the component returned.
 *
 *   const react = await vi.hoisted(async () => (await import('./mini-react')).miniReact());
 *   vi.mock('react', async (real) => ({ ...(await real<object>()), ...react.api }));
 */
type Cleanup = void | (() => void);
interface Cell {
  v: unknown;
  deps?: unknown[];
  cleanup?: Cleanup;
}
interface Root {
  cells: Cell[];
  at: number;
  dirty: boolean;
  dead: boolean;
  due: (() => void)[];
  flush: () => void;
}

export interface Mounted<P, R> {
  readonly now: R;
  /** Renders again with some other props. */
  update: (props?: Partial<P>) => void;
  /** Runs a callback as React does it: all its state changes, then one render. */
  act: (run: (now: R) => void) => void;
  unmount: () => void;
}

export function miniReact() {
  let current: Root;
  let busy = false;
  const cell = (make: () => unknown): [Cell, Root] => {
    const root = current;
    const c = (root.cells[root.at] ??= { v: make() });
    root.at += 1;
    return [c, root];
  };
  const changed = (a?: unknown[], b?: unknown[]) => !a || !b || a.some((x, i) => !Object.is(x, b[i]));
  const call = (v: unknown) => (typeof v === 'function' ? (v as () => unknown)() : v);

  const useRef = (v?: unknown) => cell(() => ({ current: v }))[0].v as { current: unknown };
  const useState = (first?: unknown) => {
    const [c, root] = cell(() => call(first));
    const setter = useRef();
    setter.current ??= (v: unknown) => {
      const next = typeof v === 'function' ? (v as (held: unknown) => unknown)(c.v) : v;
      if (root.dead || Object.is(c.v, next)) return;
      c.v = next;
      root.dirty = true;
      if (!busy) queueMicrotask(root.flush);
    };
    return [c.v, setter.current];
  };
  const memo = (fn: () => unknown, deps?: unknown[]) => {
    const [c] = cell(() => undefined);
    if (changed(c.deps, deps)) Object.assign(c, { v: fn(), deps });
    return c.v;
  };
  const useEffect = (fn: () => Cleanup, deps?: unknown[]) => {
    const [c, root] = cell(() => undefined);
    if (!changed(c.deps, deps)) return;
    root.due.push(() => {
      c.cleanup?.();
      c.deps = deps;
      c.cleanup = fn();
    });
  };
  const useSyncExternalStore = (subscribe: (tell: () => void) => () => void, read: () => unknown) => {
    const [, again] = useState(0) as [number, (f: (n: number) => number) => void];
    useEffect(() => subscribe(() => again((n) => n + 1)), [subscribe]);
    return read();
  };
  const api = {
    useRef,
    useState,
    useMemo: memo,
    useEffect,
    useLayoutEffect: useEffect,
    useSyncExternalStore,
    useCallback: (fn: unknown, deps?: unknown[]) => memo(() => fn, deps),
    useEffectEvent: (fn: (...args: unknown[]) => unknown) => {
      const latest = useRef() as { current: typeof fn };
      latest.current = fn;
      return (...args: unknown[]) => latest.current(...args);
    },
  };

  function mount<P extends object, R>(hook: (props: P) => R, first: P): Mounted<P, R> {
    let props = first;
    let result: R;
    const root: Root = { cells: [], at: 0, dirty: true, dead: false, due: [], flush: () => {} };
    root.flush = () => {
      if (busy || root.dead) return;
      busy = true;
      try {
        for (let n = 0; root.dirty; n++) {
          if (n > 50) throw new Error('This renders for ever');
          Object.assign(root, { dirty: false, at: 0, due: [] });
          current = root;
          result = hook(props);
          // React throws away a render that changed its own state.
          if (!root.dirty) for (const run of root.due) run();
        }
      } finally {
        busy = false;
      }
    };
    root.flush();
    const update = (more: Partial<P> = {}) => {
      props = { ...props, ...more };
      root.dirty = true;
      root.flush();
    };
    return {
      get now() {
        return result;
      },
      update,
      act: (run) => {
        busy = true;
        try {
          run(result);
        } finally {
          busy = false;
        }
        root.flush();
      },
      unmount: () => {
        root.dead = true;
        for (const c of root.cells) c.cleanup?.();
      },
    };
  }
  return { api, mount };
}
