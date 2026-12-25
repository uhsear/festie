// The ended-festival bar waits while two other bars show. When it comes back, it does not speak again and its detail is as it was.
// Mobile vitest has no RN renderer, so the component runs as a function with a small useState and useEffect.
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Effect {
  deps: unknown[];
  cleanup?: void | (() => void);
}
const h = vi.hoisted(() => ({ kept: [] as unknown[], at: 0, os: 'ios', readOnly: true, announce: vi.fn(), after: [] as (() => void)[] }));

vi.mock('react', async (original) => {
  const useEffect = (run: () => void | (() => void), deps: unknown[]) => {
    const at = h.at++;
    const last = h.kept[at] as Effect | undefined;
    if (last && deps.every((dep, i) => Object.is(dep, last.deps[i]))) return;
    h.after.push(() => {
      last?.cleanup?.();
      h.kept[at] = { deps, cleanup: run() };
    });
  };
  return {
    ...(await original<object>()),
    useEffect,
    useLayoutEffect: useEffect,
    useState: (first: unknown) => {
      const at = h.at++;
      if (!(at in h.kept)) h.kept[at] = first;
      return [h.kept[at], (next: unknown) => (h.kept[at] = typeof next === 'function' ? next(h.kept[at]) : next)];
    },
  };
});
vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: h.announce },
  Platform: {
    get OS() {
      return h.os;
    },
  },
  Text: 'Text',
  View: 'View',
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 47 }) }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() }, usePathname: () => '/' }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('@festie/shared/hooks', () => ({ useFestivalReadOnly: () => h.readOnly }));
vi.mock('@festie/shared/stores', () => ({ useAuthStore: () => false }));
vi.mock('../contexts/TopBannerContext', () => ({ useFestivalPickerOpen: () => false }));
vi.mock('../components/AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('../hooks/useTokens', async () => {
  const { colors, spacing } = await import('@festie/shared/tokens');
  return { makeStyles: () => () => ({}), typeStyle: () => ({}), iconSize: {}, MAX_FONT_SCALE: 2, useTokens: () => ({ colors, spacing }) };
});

const { default: ArchivedBanner } = await import('../components/ArchivedBanner');

type Node = ReactElement<{ children: Node[] & Node; onPress: () => void; accessibilityState: object; accessibilityLiveRegion: string }>;

/** Draws the bar, runs its effects, and draws again for the state they set. */
function draw(hidden: boolean) {
  const onActiveChange = vi.fn();
  let tree: Node | null = null;
  for (let i = 0; i < 3; i++) {
    h.at = 0;
    tree = ArchivedBanner({ padTop: true, hidden, onActiveChange }) as Node | null;
    h.after.splice(0).forEach((run) => run());
  }
  const [toggle] = tree?.props.children ?? [];
  return { toggle, live: toggle?.props.children[0]!.props.accessibilityLiveRegion };
}

beforeEach(() => {
  Object.assign(h, { kept: [], os: 'ios', readOnly: true, after: [] });
  h.announce.mockClear();
});

describe('the ended-festival bar that waits and comes back', () => {
  it('draws nothing while it waits', () => {
    expect(draw(true).toggle).toBeUndefined();
    expect(draw(false).toggle).toBeDefined();
  });

  it('speaks once on an iPhone', () => {
    draw(false);
    draw(true);
    draw(false);
    expect(h.announce).toHaveBeenCalledTimes(1);
  });

  it('is a live region on Android only until it goes the first time, and again for the next festival that is over', () => {
    h.os = 'android';
    expect(draw(false).live).toBe('polite');
    draw(true);
    expect(draw(false).live).toBe('none');
    h.readOnly = false;
    draw(false);
    h.readOnly = true;
    expect(draw(false).live).toBe('polite');
    expect(h.announce).not.toHaveBeenCalled();
  });

  it('keeps an open detail open', () => {
    draw(false).toggle!.props.onPress();
    expect(draw(false).toggle!.props.accessibilityState).toEqual({ expanded: true });
    draw(true);
    expect(draw(false).toggle!.props.accessibilityState).toEqual({ expanded: true });
  });
});
