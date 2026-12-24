import { useRef, type RefObject } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import type { CrewTabKey } from '@festie/shared/utils';

/** How far down each crew section was left. The crew screen holds it, because a section unmounts on a switch. */
export type SectionPlaces = Partial<Record<CrewTabKey, number>>;

/**
 * Puts a crew section back where the person left it. It scrolls once, as soon as the content is tall
 * enough, and never after a touch. Spread `handlers` on the scroll view, and call `release` before the
 * app itself scrolls the section, so a form that opens wins over the kept place.
 */
export function useKeptScroll(placesRef: RefObject<SectionPlaces>, section: CrewTabKey, scrollTo: (y: number) => void) {
  const content = useRef(0);
  const viewport = useRef(0);
  const settled = useRef(false);

  const release = () => {
    if (settled.current) return;
    settled.current = true;
    placesRef.current[section] = 0;
  };
  const fit = () => {
    if (!content.current || !viewport.current) return;
    const end = Math.max(0, content.current - viewport.current);
    const place = placesRef.current[section] ?? 0;
    // A closed form or a removed row can leave the kept place below the new end.
    if (settled.current) placesRef.current[section] = Math.min(place, end);
    // One point of slack for heights that the platform rounds.
    else if (place <= end + 1) {
      settled.current = true;
      if (place > 0) scrollTo(place);
    }
  };
  // Every scroll event, because Android sends no end event for a scroll that the app makes.
  const save = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!settled.current) return;
    const end = nativeEvent.contentSize.height - nativeEvent.layoutMeasurement.height;
    placesRef.current[section] = Math.max(0, Math.min(nativeEvent.contentOffset.y, end));
  };

  return {
    release,
    handlers: {
      onLayout: (e: LayoutChangeEvent) => {
        viewport.current = e.nativeEvent.layout.height;
        fit();
      },
      onContentSizeChange: (_width: number, height: number) => {
        content.current = height;
        fit();
      },
      onTouchStart: release,
      onScroll: save,
    },
  };
}
