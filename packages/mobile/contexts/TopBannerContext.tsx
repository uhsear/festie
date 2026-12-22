import { createContext, useContext, useState, type ReactNode } from 'react';

// Two contexts so the root, which only writes, does not re-render when the height changes.
const HeightContext = createContext(0);
const SetHeightContext = createContext<(height: number) => void>(() => {});

/**
 * Height of the root top banner stack (OfflineBanner, SosBanner, AnnouncementBanner), status-bar
 * inset included, or 0 while no bar shows. The stack sits in flow above the navigator; the root
 * reads this to zero the navigator's top inset while a bar shows.
 */
export function TopBannerProvider({ children }: { children: ReactNode }) {
  const [height, setHeight] = useState(0);
  return (
    <SetHeightContext.Provider value={setHeight}>
      <HeightContext.Provider value={height}>{children}</HeightContext.Provider>
    </SetHeightContext.Provider>
  );
}

export function useTopBannerHeight(): number {
  return useContext(HeightContext);
}

export function useSetTopBannerHeight(): (height: number) => void {
  return useContext(SetHeightContext);
}
