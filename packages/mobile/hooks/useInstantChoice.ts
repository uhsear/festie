import { useCallback, useRef, useState } from 'react';

/**
 * Answers a tap on a chip or segment in the same frame, however long the screen behind it takes.
 * `shown` is the tapped option at once; `commit` runs one frame later, so only the control renders first.
 * A new tap cancels a commit that has not run yet. One frame after the commit `shown` follows `value`
 * again, so a choice that the screen did not take goes back.
 */
export function useInstantChoice<T>(value: T, commit: (next: T) => void) {
  const [tapped, setTapped] = useState<{ option: T } | null>(null);
  const frame = useRef(0);

  // No cancel on unmount: a tap just before the control goes away still counts.
  const choose = useCallback(
    (next: T) => {
      cancelAnimationFrame(frame.current);
      setTapped({ option: next });
      frame.current = requestAnimationFrame(() => {
        commit(next);
        frame.current = requestAnimationFrame(() => setTapped(null));
      });
    },
    [commit],
  );

  return { shown: tapped ? tapped.option : value, choose };
}
