import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

type Scrollable = {
  scrollToOffset?: (params: { offset: number; animated?: boolean }) => void;
  scrollTo?: (params: { y: number; animated?: boolean }) => void;
};

/**
 * Admin result notices sit at the top of a long list, so a decision on a lower row
 * is invisible. Each new notice (pass a fresh object per notice) scrolls the list
 * to the top and is spoken on iOS and Android; `accessibilityLiveRegion` alone is
 * Android-only. Attach the returned ref to the FlatList or ScrollView.
 */
export function useNoticeScroll<T>(notice: { text: string } | null) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!notice) return;
    // Android speaks the notice through its live region; announcing too would read it twice.
    if (Platform.OS !== 'android') AccessibilityInfo.announceForAccessibility(notice.text);
    // FlatList has scrollToOffset, ScrollView has scrollTo; their instance types do not share a shape.
    const list = ref.current as Scrollable | null;
    list?.scrollToOffset?.({ offset: 0, animated: false });
    list?.scrollTo?.({ y: 0, animated: false });
  }, [notice]);
  return ref;
}
