type Loader = () => Promise<unknown>;

/**
 * Starts the chunk of an admin section before anyone clicks it: when a pointer or the keyboard reaches its sidebar
 * button, and then one section per idle slot. `tabIds.current` lists the sidebar buttons in the order they draw.
 * Returns the function that stops it.
 */
export function startTabPrefetch(loaders: Record<string, Loader>, tabIds: { current: readonly string[] }): () => void {
  const warm = (e: Event) => {
    const button = (e.target as Element | null)?.closest?.('nav[aria-label="Admin sections"] button');
    const buttons = button?.parentElement?.children;
    const id = buttons ? tabIds.current[[...buttons].indexOf(button!)] : undefined;
    if (id) void loaders[id]?.();
  };
  document.addEventListener('pointerover', warm);
  document.addEventListener('focusin', warm);

  let stopped = false;
  const queue = Object.values(loaders);
  const idle = (run: () => void) =>
    typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(run, { timeout: 5000 }) : window.setTimeout(run, 2000);
  const next = () => {
    const load = queue.shift();
    if (stopped || !load) return;
    // A failed prefetch is not an error: the section's own load runs again on the click and reports it there.
    void load().catch(() => undefined);
    idle(next);
  };
  idle(next);

  return () => {
    stopped = true;
    document.removeEventListener('pointerover', warm);
    document.removeEventListener('focusin', warm);
  };
}
