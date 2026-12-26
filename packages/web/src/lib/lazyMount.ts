import { useEffect, useRef, useState, type ComponentType } from 'react';

const LOAD_FAILED = "Couldn't open that. Check your connection and try again.";

const listeners = new Set<(message: string) => void>();
let telling = false;

/** ToastProvider shows the message when something a person asked for did not load. Returns an unsubscribe function. */
export function onLazyLoadFailed(listener: (message: string) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Parts that one tap asks for can fail together: say it once. */
function tellLoadFailed() {
  if (telling) return;
  telling = true;
  setTimeout(() => {
    telling = false;
    listeners.forEach((listener) => listener(LOAD_FAILED));
  });
}

/**
 * Keeps a component's chunk out of the entry bundle until it is first wanted, then keeps it mounted so its exit
 * animation and focus return still run. React.lazy is avoided on purpose: it suspends on first render even with
 * the chunk cached, and React then holds the content back about 300 ms.
 *
 * `useLazyMount(wanted)` returns the component once `wanted` has been true at least once and the chunk is in
 * (null before that). With the chunk already cached it returns the component on that same render. `prefetch`
 * warms the chunk, for example on pointerdown, so the first open does not wait on the network.
 * `ready` gives the component when its chunk is in, else null, for a caller that picks its own moment to show it.
 * If the load fails, `onFail` runs so the caller can reset its trigger; the next time `wanted` turns true, the load is tried again.
 * Pass `onFail` where a person asked for the part: a toast then says that it did not open, unless `onFail` returns true
 * because it said so itself.
 *
 * WebKit tries a failed file again only when `import()` names that file. A file that failed as a static import of the
 * chunk leaves the chunk dead until a reload. So a loader first imports, by name, each late file its chunk shares.
 */
export function createLazyMount<P extends object>(loader: () => Promise<{ default: ComponentType<P> }>) {
  let loaded: ComponentType<P> | null = null;
  let pending: Promise<ComponentType<P>> | null = null;
  const load = () => {
    pending ??= loader().then(
      (m) => (loaded = m.default),
      (err: unknown) => {
        pending = null;
        throw err;
      },
    );
    return pending;
  };
  const prefetch = () => {
    load().catch(() => {});
  };

  function useLazyMount(wanted: boolean, onFail?: () => boolean | void): ComponentType<P> | null {
    const [Comp, setComp] = useState<ComponentType<P> | null>(() => loaded);
    const [asked, setAsked] = useState(wanted);
    if (wanted && !asked) setAsked(true);
    // Callers pass an inline setter: a ref keeps the load effect from re-running on every render.
    const onFailRef = useRef(onFail);
    useEffect(() => {
      onFailRef.current = onFail;
    });
    // `wanted` is a dependency so a failed load is tried again the next time the component is wanted.
    useEffect(() => {
      if (!asked || !wanted || Comp) return;
      let live = true;
      load().then(
        (c) => {
          if (live) setComp(() => c);
        },
        (err: unknown) => {
          console.error('A lazy component failed to load:', err);
          if (live && onFailRef.current && !onFailRef.current()) tellLoadFailed();
        },
      );
      return () => {
        live = false;
      };
    }, [asked, wanted, Comp]);
    return asked ? (Comp ?? loaded) : null;
  }

  return { useLazyMount, prefetch, ready: () => loaded };
}
