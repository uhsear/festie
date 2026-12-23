/** Most toasts on screen at once. Undo toasts may exceed it: evicting one strands a delete that is still pending. */
const MAX_TOASTS = 3;

/** Appends `next`, evicting the oldest plain toasts beyond the cap. Returns the new list and the evicted ids. */
export function capToasts<T extends { id: string | number; onUndo?: () => void }>(
  prev: T[],
  next: T,
): { list: T[]; evicted: T['id'][] } {
  const list = [...prev, next];
  const evicted: T['id'][] = [];
  while (list.length > MAX_TOASTS) {
    const idx = list.findIndex((t) => !t.onUndo);
    if (idx === -1 || list[idx] === next) break;
    evicted.push(list.splice(idx, 1)[0]!.id);
  }
  return { list, evicted };
}
