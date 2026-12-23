/**
 * Turns for a single form that a background failure also wants: a failed draft
 * waits until the form is closed, so it never lands in an open edit or over
 * another draft. Waiters get the form one at a time, oldest first.
 */
export function createFormTurn() {
  let taken = false;
  const waiting: (() => void)[] = [];
  const next = () => {
    if (taken) return;
    const release = waiting.shift();
    if (!release) return;
    // Taken before the caller reopens the form, so a second waiter cannot slip in.
    taken = true;
    release();
  };
  return {
    isTaken: () => taken,
    setOpen: (open: boolean) => {
      taken = open;
      next();
    },
    wait: () =>
      new Promise<void>((resolve) => {
        waiting.push(resolve);
        next();
      }),
  };
}
