import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { afterPaint } from '../lib/afterPaint';

/** How long a pressed control stays lit when its navigation never lands (for example a blocked one). */
const GIVE_UP_MS = 1000;

/**
 * Lights the pressed tab in the next frame, then does the slow work (a page render or a store write) behind it.
 *
 * `shown` is the key to draw as selected: the pressed one until `current` catches up. Use it for the look only and keep
 * aria-current, aria-selected and aria-pressed on the real value. The selected look must not have a colour transition,
 * because the first frame would still show the old colour and the work that follows would freeze it there. A control that
 * keeps a `scale` transition also needs `motion-reduce:!transition-none`: animations.css adds the colours back there.
 * The last press wins. Never use it for SOS, which must act in the press itself.
 */
export function useAnswerFirst<K extends string | number>(current: K | null) {
  const [pressed, setPressed] = useState<K>();
  const cancel = useRef(() => {});
  if (pressed !== undefined && pressed === current) setPressed(undefined);

  useEffect(() => () => cancel.current(), []);

  const drop = () => {
    cancel.current();
    setPressed(undefined);
  };

  /** `run` may return the navigation's promise. The pressed key clears when it settles, so a redirect cannot leave a wrong tab lit. */
  const answer = (key: K, run: () => void | Promise<void>) => {
    if (key === current) {
      drop();
      void run();
      return;
    }
    cancel.current();
    setPressed(key);
    let live = true;
    let giveUp: number | undefined;
    const clear = () => {
      if (live) setPressed(undefined);
    };
    const cancelRun = afterPaint(() => {
      giveUp = window.setTimeout(clear, GIVE_UP_MS);
      try {
        const landed = run();
        if (landed instanceof Promise) void landed.finally(clear);
      } catch (err) {
        clear();
        throw err;
      }
    });
    cancel.current = () => {
      live = false;
      cancelRun();
      window.clearTimeout(giveUp);
    };
  };

  /** For a Link's onClick. Modified and middle clicks, and the tab that is already current, stay with the Link. */
  const answerLink = (event: MouseEvent, key: K, go: () => void | Promise<void>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (key === current) {
      drop();
      return;
    }
    // A Link skips its own navigation after preventDefault.
    event.preventDefault();
    answer(key, go);
  };

  return { shown: pressed ?? current, answer, answerLink };
}
