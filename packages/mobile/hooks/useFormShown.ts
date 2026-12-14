import { useCallback, useEffect, useRef } from 'react';
import type { LayoutChangeEvent } from 'react-native';

/**
 * Returns an `onLayout` for a create/edit form box that reports its y offset once
 * per time the form opens, so a parent ScrollView can bring it on screen (a form
 * that mounts above a far-down Edit button otherwise looks like a dead tap).
 */
export function useFormShown(open: boolean, onFormShown?: (y: number) => void) {
  const reported = useRef(false);
  useEffect(() => {
    if (!open) reported.current = false;
  }, [open]);
  return useCallback(
    (e: LayoutChangeEvent) => {
      if (reported.current) return;
      reported.current = true;
      onFormShown?.(e.nativeEvent.layout.y);
    },
    [onFormShown],
  );
}
