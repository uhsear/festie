import type { RefObject } from 'react';
import { TextInput, type ScrollViewInstance } from 'react-native';
import { useKeyboardInset } from './useKeyboardInset';
import { useReduceMotion } from './useReduceMotion';

/** Space kept above a focused field after it scrolls clear of the Android keyboard. */
const FIELD_TOP_MARGIN = 96;

/**
 * `useKeyboardInset` for a ScrollView body: returns the Android keyboard height to render as a spacer
 * at the end of the content, and scrolls the focused field near the top once the keyboard opens.
 */
export function useKeyboardScrollInset(scrollRef: RefObject<ScrollViewInstance | null>): number {
  const reduceMotion = useReduceMotion();
  return useKeyboardInset(() => {
    const field = TextInput.State.currentlyFocusedInput();
    const content = scrollRef.current?.getInnerViewRef();
    if (!field || !content) return;
    field.measureLayout(content, (_x, y) => {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - FIELD_TOP_MARGIN), animated: !reduceMotion });
    });
  });
}
