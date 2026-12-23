import { useCallback, useRef, useState } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/** True while content is scrolled under a pinned header, for the line that separates the two. */
export function useScrollEdge() {
  const [scrolled, setScrolled] = useState(false);
  const viewport = useRef(0);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    viewport.current = e.nativeEvent.layoutMeasurement.height;
    setScrolled(e.nativeEvent.contentOffset.y > 0);
  }, []);
  // A shorter list can clamp the offset to the top without a scroll event.
  const onContentSizeChange = useCallback((_width: number, height: number) => {
    if (height <= viewport.current) setScrolled(false);
  }, []);
  return { scrolled, onScroll, onContentSizeChange };
}
