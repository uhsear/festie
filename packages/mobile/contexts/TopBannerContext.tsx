import { createContext, useContext, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Two contexts so the root, which only writes, does not re-render when the height changes.
const HeightContext = createContext(0);
const SetHeightContext = createContext<(height: number) => void>(() => {});
// Same split: the picker writes, the archived banner reads.
const PickerOpenContext = createContext(false);
const SetPickerOpenContext = createContext<(open: boolean) => void>(() => {});

/**
 * Height of the root top banner stack (OfflineBanner, SosBanner, AnnouncementBanner), status-bar
 * inset included, or 0 while no bar shows. The stack sits in flow above the navigator; the root
 * reads this to zero the navigator's top inset while a bar shows.
 */
export function TopBannerProvider({ children }: { children: ReactNode }) {
  const [height, setHeight] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  return (
    <SetHeightContext.Provider value={setHeight}>
      <SetPickerOpenContext.Provider value={setPickerOpen}>
        <HeightContext.Provider value={height}>
          <PickerOpenContext.Provider value={pickerOpen}>{children}</PickerOpenContext.Provider>
        </HeightContext.Provider>
      </SetPickerOpenContext.Provider>
    </SetHeightContext.Provider>
  );
}

export function useTopBannerHeight(): number {
  return useContext(HeightContext);
}

/**
 * The status-bar space a screen header still has to leave free: none while a root bar holds it.
 * The root zeroes the inset for the navigator, but on iOS each native tab measures its own insets, so
 * a tab that was first laid out off screen reports the full inset below the bar. On Android the root
 * moves the navigator up by the inset instead, so the header keeps it.
 */
export function useHeaderTopInset(): number {
  const { top } = useSafeAreaInsets();
  const bannerShows = useTopBannerHeight() > 0;
  return Platform.OS !== 'android' && bannerShows ? 0 : top;
}

export function useSetTopBannerHeight(): (height: number) => void {
  return useContext(SetHeightContext);
}

/** True while the festival picker is on screen: a bar about the current festival hides, because the picker is not about it. */
export function useFestivalPickerOpen(): boolean {
  return useContext(PickerOpenContext);
}

export function useSetFestivalPickerOpen(): (open: boolean) => void {
  return useContext(SetPickerOpenContext);
}
