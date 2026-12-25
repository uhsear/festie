import { useCallback, useEffect, useRef } from 'react';
import { Keyboard, TextInput, type HostInstance, type ScrollViewInstance } from 'react-native';
import { useReduceMotion } from './useReduceMotion';
import { useTokens } from './useTokens';

/**
 * Keeps the words of a mistake above the keyboard, which covers what stands under the focused field.
 * Give `scrollRef` to the ScrollView, `wordsRef` to the part with the words, and `show` to the onLayout of the
 * ScrollView, because it can get its final height after the keyboard event. A part that is in view does not move.
 * A field in use never leaves the view for the words, for example the first field of a long form.
 */
export function useWordsInView() {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const reduceMotion = useReduceMotion();
  const gap = useTokens().spacing[2];
  const words = useRef<HostInstance | null>(null);
  // A field gives its words back when it loses the focus, which is before the keyboard has closed.
  const lastWords = useRef<HostInstance | null>(null);

  /** `home` returns the form to its top when the words are in view there too. */
  const reveal = useCallback(
    (home: boolean) => {
      const part = home ? lastWords.current : words.current;
      const scroll = scrollRef.current;
      const content = scroll?.getInnerViewRef();
      if (!part || !scroll || !content) return;
      part.measureLayout(content, (_x, y, _width, height) =>
        part.measureInWindow((_left, partTop) =>
          scroll.measureInWindow((_scrollLeft, top, _scrollWidth, scrollHeight) => {
            const keyboardTop = (Keyboard.isVisible() ? Keyboard.metrics()?.screenY : undefined) ?? Infinity;
            const room = Math.min(top + scrollHeight, keyboardTop) - top;
            const bottom = y + height + gap;
            const inView = partTop >= top && partTop + height + gap <= top + room;
            if (home && bottom <= room) return scroll.scrollTo({ y: 0, animated: !reduceMotion });
            if (inView) return;
            const scrollNoFurtherThan = (limit: number) =>
              scroll.scrollTo({ y: Math.max(0, Math.min(y, bottom - room, limit)), animated: !reduceMotion });
            // react-native-web has no currentlyFocusedInput.
            const field = TextInput.State.currentlyFocusedInput?.();
            if (field) field.measureLayout(content, (_fieldLeft, fieldTop) => scrollNoFurtherThan(fieldTop - gap));
            else scrollNoFurtherThan(Infinity);
          }),
        ),
      );
    },
    [reduceMotion, gap],
  );
  const show = useCallback(() => reveal(false), [reveal]);
  const goHome = useCallback(() => reveal(true), [reveal]);

  const wordsRef = useCallback(
    (part: HostInstance | null) => {
      words.current = part;
      lastWords.current = part;
      show();
      // A part that goes must not take the place of a part that came after it.
      return () => {
        if (words.current === part) words.current = null;
      };
    },
    [show],
  );

  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', show);
    return () => sub.remove();
  }, [show]);

  return { scrollRef, wordsRef, show, goHome };
}
