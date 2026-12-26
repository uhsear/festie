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
 * With `keepPosition`, a success notice is only spoken: a row save in a long list keeps its place.
 * Errors still scroll up, because nothing else shows that the save failed.
 * One notice can ask for the same with its own `keepPosition`.
 */
export function useNoticeScroll<T>(notice: { text: string; error?: boolean; keepPosition?: boolean } | null, opts?: { keepPosition?: boolean }) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!notice) return;
    // Android speaks the notice through its live region; announcing too would read it twice.
    if (Platform.OS !== 'android') AccessibilityInfo.announceForAccessibility(notice.text);
    if (opts?.keepPosition && !notice.error) return;
    if (notice.keepPosition) return;
    // FlatList has scrollToOffset, ScrollView has scrollTo; their instance types do not share a shape.
    const list = ref.current as Scrollable | null;
    list?.scrollToOffset?.({ offset: 0, animated: false });
    list?.scrollTo?.({ y: 0, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a notice object is the trigger; keepPosition is constant per screen.
  }, [notice]);
  return ref;
}
