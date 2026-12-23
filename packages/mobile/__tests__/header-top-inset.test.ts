import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useHeaderTopInset } from '../contexts/TopBannerContext';

// `bannerHeight` is what the banner height context holds; 59 is what a native tab measures by itself.
const env = vi.hoisted(() => ({ os: 'ios', bannerHeight: 0 }));
vi.mock('react', async (load) => ({ ...(await load<object>()), useContext: () => env.bannerHeight }));
vi.mock('react-native', () => ({ Platform: { get OS() { return env.os; } } }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 59, right: 0, bottom: 34, left: 0 }) }));

describe('useHeaderTopInset', () => {
  beforeEach(() => {
    env.os = 'ios';
    env.bannerHeight = 0;
  });

  it('leaves the status bar free when no root bar shows', () => {
    expect(useHeaderTopInset()).toBe(59);
  });

  it('leaves no second gap under a root bar on iOS, although the tab reports the full inset', () => {
    env.bannerHeight = 92;
    expect(useHeaderTopInset()).toBe(0);
  });

  it('keeps the inset on Android, where the root moves the navigator up by it', () => {
    env.os = 'android';
    env.bannerHeight = 92;
    expect(useHeaderTopInset()).toBe(59);
  });
});
