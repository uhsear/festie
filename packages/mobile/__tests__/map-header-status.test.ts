import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AGING_MAX_AGE_MS, LIVE_MAX_AGE_MS, buildOfflineSteps, summarizeOffline } from '@festie/shared/utils';
import { read } from './read-source';

const NOW = 1_800_000_000_000;

const h = vi.hoisted(() => ({
  signedIn: true,
  readOnly: false,
  offlineMode: false,
  pendingSync: 0,
  cachedAt: null as number | null,
  lowPowerMode: false,
  width: 390,
  largeText: false,
  hook: {} as Record<string, unknown>,
  download: vi.fn(),
}));

// No React renderer in this node harness: every hook is mocked, so each component is called as a plain function.
vi.mock('react-native', () => ({ View: 'View', Text: 'Text', useWindowDimensions: () => ({ width: h.width }) }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('@festie/shared/hooks', () => ({ useFestivalReadOnly: () => h.readOnly }));
vi.mock('@festie/shared/stores', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: h.signedIn ? { id: 'u1' } : null }),
  useCrewStore: (sel: (s: unknown) => unknown) => sel({ _cachedAt: h.cachedAt }),
  useFestivalModeStore: (sel: (s: unknown) => unknown) => sel({ lowPowerMode: h.lowPowerMode }),
  useUIStore: (sel: (s: unknown) => unknown) => sel({ offlineMode: h.offlineMode, pendingSync: h.pendingSync }),
}));
vi.mock('../hooks/useTokens', () => ({
  makeStyles: () => () => ({}),
  useLargeText: () => h.largeText,
  MAX_FONT_SCALE: 1.4,
  useTokens: () => ({ iconSize: {}, colors: { text: { secondary: 'secondary', muted: 'muted' } } }),
}));
vi.mock('../hooks/useNow', () => ({ useNow: () => NOW }));
vi.mock('../hooks/useOfflineDownload', () => ({ useOfflineDownload: () => h.hook }));
vi.mock('../components/AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('../components/FreshnessChip', () => ({ default: 'FreshnessChip' }));
vi.mock('../components/OfflineStatusChip', () => ({ default: 'OfflineStatusChip' }));
vi.mock('../components/LowPowerControls', () => ({ LowPowerIndicator: 'LowPowerIndicator' }));

const { MapStatusRow, MapDownloadButton } = await import('../components/MapHeaderStatus');

type Status = 'idle' | 'syncing' | 'ready' | 'error';
type Node = ReactElement<Record<string, unknown> & { children: unknown }>;

/** `saved` is the schedule step, `rest` every other one. */
function offline(saved: Status, rest: Status = saved, isDownloading = false, phase: 'live' | 'post' = 'live') {
  const at = (status: Status) => ({ status, syncedAt: status === 'ready' ? NOW : null });
  const steps = buildOfflineSteps(
    { schedule: at(saved), picks: at(rest), crew: at(rest), weather: at(rest), art: at(rest) },
    { hasCrew: true, map: null },
  );
  h.hook = { summary: summarizeOffline(steps, phase), download: h.download, isDownloading, hasMap: true };
}

/** The chips the status row holds, or null when the row is not rendered at all. */
function row(): string[] | null {
  const out = MapStatusRow({ festivalId: 'f1' }) as Node | null;
  if (!out) return null;
  return (out.props.children as (Node | null)[]).filter((c): c is Node => !!c).map((c) => c.type as string);
}

const button = () => MapDownloadButton({ festivalId: 'f1' }) as Node | null;

beforeEach(() => {
  Object.assign(h, { signedIn: true, readOnly: false, offlineMode: false, pendingSync: 0, cachedAt: NOW, lowPowerMode: false, width: 390, largeText: false });
  offline('ready');
});

describe('map status row', () => {
  it('is absent while the data is live or aging, so the map does not resize after five minutes', () => {
    expect(row()).toBeNull();
    h.cachedAt = NOW - LIVE_MAX_AGE_MS - 1;
    expect(row()).toBeNull();
    offline('idle');
    expect(row()).toBeNull();
  });

  it('shows the freshness chip when stale, offline or with queued changes', () => {
    h.cachedAt = NOW - AGING_MAX_AGE_MS;
    expect(row()).toEqual(['FreshnessChip', 'LowPowerIndicator']);
    h.cachedAt = NOW;
    h.offlineMode = true;
    expect(row()).toEqual(['FreshnessChip', 'LowPowerIndicator']);
    h.offlineMode = false;
    h.pendingSync = 2;
    expect(row()).toEqual(['FreshnessChip', 'LowPowerIndicator']);
  });

  it('leaves no empty strip when there is nothing cached to describe', () => {
    h.cachedAt = null;
    h.offlineMode = true;
    h.signedIn = false;
    expect(row()).toBeNull();
  });

  it('shows the download chip only while a download runs or after one failed', () => {
    offline('ready', 'idle', true);
    expect(row()).toEqual(['OfflineStatusChip', 'LowPowerIndicator']);
    offline('ready', 'error');
    expect(row()).toEqual(['OfflineStatusChip', 'LowPowerIndicator']);
    h.signedIn = false;
    expect(row()).toBeNull();
  });

  it('keeps the low power chip', () => {
    h.lowPowerMode = true;
    expect(row()).toEqual(['LowPowerIndicator']);
  });
});

describe('map header download icon', () => {
  it('starts the download and names what is not saved', () => {
    offline('ready', 'idle');
    expect(button()!.props).toMatchObject({
      onPress: h.download,
      disabled: false,
      accessibilityLabel:
        'Download for offline · 1 of 5 saved. Not saved yet: My picks, Crew plan, Weather, Artist art',
    });
  });

  it('is disabled offline and says why', () => {
    offline('idle');
    h.offlineMode = true;
    expect(button()!.props).toMatchObject({ disabled: true, accessibilityLabel: 'Connect to download' });
  });

  it('shows a word of its spoken label, and the icon alone on a narrow screen or at large text', () => {
    const word = () => {
      const text = (button()!.props.children as (Node | null)[]).find((c) => c?.type === 'Text');
      return text ? String(text.props.children).trim() : null;
    };
    const spoken = () => String(button()!.props.accessibilityLabel).toLowerCase();
    offline('idle');
    expect(word()).toBe('Download');
    expect(spoken()).toMatch(/^download/);
    h.offlineMode = true;
    expect(word()).toBe('Download');
    expect(spoken()).toContain('download');
    h.width = 320;
    expect(word()).toBeNull();
    Object.assign(h, { width: 390, largeText: true });
    expect(word()).toBeNull();
  });

  it('is absent for a guest, on a past festival, when saved, running or failed', () => {
    offline('idle');
    h.signedIn = false;
    expect(button()).toBeNull();
    h.signedIn = true;
    h.readOnly = true;
    expect(button()).toBeNull();
    h.readOnly = false;
    offline('idle', 'idle', false, 'post');
    expect(button()).toBeNull();
    offline('ready');
    expect(button()).toBeNull();
    offline('ready', 'idle', true);
    expect(button()).toBeNull();
    offline('ready', 'error');
    expect(button()).toBeNull();
  });
});

describe('a festival with no offline map', () => {
  const unmapped = (...args: Parameters<typeof offline>) => {
    offline(...args);
    h.hook.hasMap = false;
  };

  it('offers no download in the header and shows none in the row', () => {
    unmapped('idle');
    expect(button()).toBeNull();
    h.offlineMode = true;
    expect(button()).toBeNull();
    h.offlineMode = false;
    unmapped('ready', 'idle', true);
    expect(row()).toBeNull();
    unmapped('ready', 'error');
    expect(row()).toBeNull();
  });

  it('still says when the crew data is offline or has queued changes', () => {
    unmapped('ready', 'error');
    h.offlineMode = true;
    expect(row()).toEqual(['FreshnessChip', 'LowPowerIndicator']);
    h.offlineMode = false;
    h.pendingSync = 2;
    expect(row()).toEqual(['FreshnessChip', 'LowPowerIndicator']);
  });
});

describe('map tab bottom inset', () => {
  it('counts the tab bar once, for both the map controls and SOS', () => {
    const src = read('app/(tabs)/map.tsx');
    expect(src).not.toContain('IOS_NATIVE_TAB_BAR_HEIGHT');
    // OfflineMap adds insets.bottom itself, and inside a tab that already includes the bar.
    expect(src.match(/bottomInset=/g)).toHaveLength(1);
    expect(src).toContain('const tabBarInset = useTabBarInset();');
    expect(src).toContain('bottomInset={tabBarInset}');
  });
});
