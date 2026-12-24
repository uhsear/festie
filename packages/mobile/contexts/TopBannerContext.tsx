import { createContext, useContext, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import type { EdgeInsets } from 'react-native-safe-area-context';

const HeaderTopInsetContext = createContext(0);
// Two contexts, so the picker, which only writes, does not re-render when the flag changes; the archived banner reads.
const PickerOpenContext = createContext(false);
const SetPickerOpenContext = createContext<(open: boolean) => void>(() => {});

export function TopBannerProvider({ children }: { children: ReactNode }) {
  const [pickerOpen, setPickerOpen] = useState(false);
  return (
    <SetPickerOpenContext.Provider value={setPickerOpen}>
      <PickerOpenContext.Provider value={pickerOpen}>{children}</PickerOpenContext.Provider>
    </SetPickerOpenContext.Provider>
  );
}

/**
 * The root insets as the navigator below the top bars sees them. A bar holds the status-bar space, so the
 * top is zero while one shows. Android native headers ignore this and pad by the window inset, so there the
 * inset stays and the root moves the navigator up by it instead.
 */
export function insetsUnderBars(insets: EdgeInsets, barShows: boolean): EdgeInsets {
  return Platform.OS !== 'android' && barShows ? { ...insets, top: 0 } : insets;
}

/** The root gives the screen headers their top inset here. */
export const HeaderTopInsetProvider = HeaderTopInsetContext.Provider;

/**
 * The status-bar space a screen header still has to leave free: none while a root bar holds it.
 * It comes from the root and not from useSafeAreaInsets: on iOS each native tab measures its own insets
 * and reports a change only after it has drawn, so a title would jump or start under the status bar.
 */
export function useHeaderTopInset(): number {
  return useContext(HeaderTopInsetContext);
}

/** True while the festival picker is on screen: a bar about the current festival hides, because the picker is not about it. */
export function useFestivalPickerOpen(): boolean {
  return useContext(PickerOpenContext);
}

export function useSetFestivalPickerOpen(): (open: boolean) => void {
  return useContext(SetPickerOpenContext);
}
