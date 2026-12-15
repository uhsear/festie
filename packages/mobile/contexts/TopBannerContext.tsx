import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

// Two contexts so the root, which only writes, does not re-render when the height changes.
const HeightContext = createContext(0);
const SetHeightContext = createContext<(height: number) => void>(() => {});
// How many focused screen headers pad below the overlay; the native stack headers never do.
const HeaderCountContext = createContext(0);
const SetHeaderCountContext = createContext<(delta: number) => void>(() => {});

/**
 * Height of the root top overlay (OfflineBanner, SosBanner, AnnouncementBanner), status-bar
 * inset included, or 0 while no bar shows. The overlay floats over the screen, so a screen
 * header reads this to start below it instead of sitting under it.
 */
export function TopBannerProvider({ children }: { children: ReactNode }) {
  const [height, setHeight] = useState(0);
  const [headerCount, setHeaderCount] = useState(0);
  const addHeaders = useCallback((delta: number) => setHeaderCount((n) => n + delta), []);
  return (
    <SetHeightContext.Provider value={setHeight}>
      <SetHeaderCountContext.Provider value={addHeaders}>
        <HeightContext.Provider value={height}>
          <HeaderCountContext.Provider value={headerCount}>{children}</HeaderCountContext.Provider>
        </HeightContext.Provider>
      </SetHeaderCountContext.Provider>
    </SetHeightContext.Provider>
  );
}

export function useTopBannerHeight(): number {
  return useContext(HeightContext);
}

export function useSetTopBannerHeight(): (height: number) => void {
  return useContext(SetHeightContext);
}

/**
 * Adds or removes a header that pads below the overlay. ScreenHeader calls it with +1 while its
 * screen is focused. A native stack header starts at the status-bar inset and never calls it, so
 * the overlay paints over it; a screen that must stay reachable under a bar uses ScreenHeader.
 */
export function useAddPaddedHeader(): (delta: number) => void {
  return useContext(SetHeaderCountContext);
}

/** True while a focused screen header pads below the overlay (see useAddPaddedHeader). */
export function useHeaderPadsBelowBanner(): boolean {
  return useContext(HeaderCountContext) > 0;
}

/**
 * Top padding for a screen header. With no overlay it owns the status-bar inset itself
 * (`inset + rest`); with one it starts `gap` below the overlay, which already holds the inset.
 */
export function headerTopPadding(inset: number, rest: number, overlayHeight: number, gap: number): number {
  return Math.max(inset + rest, overlayHeight > 0 ? overlayHeight + gap : 0);
}

// Top-level routes whose screens set `headerShown: true` and so draw the native stack header.
const NATIVE_HEADER_ROUTES = new Set([
  'admin',
  'caught',
  'compass',
  'crew-compare',
  'crew-plan',
  'festival-mode',
  'friend-picks',
  'grid',
  'inbox',
  'picks-image',
  'plan-share',
  'rate',
  'wrap',
]);

/** True when the route draws the native header, which the root must push below the banner overlay. */
export function isNativeHeaderRoute(segment: string | undefined): boolean {
  return segment !== undefined && NATIVE_HEADER_ROUTES.has(segment);
}
