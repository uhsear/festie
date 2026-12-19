import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8');

// Native tabs mount every screen at launch. These tabs wait for a first focus (Map) or a post-launch warm-up
// (the rest, whose effects must not wait for a visit) so a cold start builds only the visible tab.
const TABS = [
  { file: 'app/(tabs)/map.tsx', screen: 'MapScreen', warmUp: 'gated' },
  { file: 'app/(tabs)/crew.tsx', screen: 'CrewScreen', warmUp: 'signedIn' },
  { file: 'app/(tabs)/picks.tsx', screen: 'PicksScreen', warmUp: true },
  { file: 'app/(tabs)/account.tsx', screen: 'AccountScreen', warmUp: 'signedIn' },
] as const;

describe('deferred tab screens', () => {
  it.each(TABS)('$file default-exports a DeferUntilFocused wrapper around $screen', ({ file, screen, warmUp }) => {
    const src = read(file);
    expect(src).toContain("import DeferUntilFocused from '../../components/DeferUntilFocused';");
    expect(src).toMatch(new RegExp(`\\nfunction ${screen}\\(\\)`));
    expect(src).not.toMatch(new RegExp(`export default function ${screen}\\b`));
    const wrapper = src.slice(src.indexOf('export default function'));
    const open = warmUp === 'gated' ? '<DeferUntilFocused warmUp={warmUp}>' : warmUp === 'signedIn' ? '<DeferUntilFocused warmUp={signedIn}>' : warmUp ? '<DeferUntilFocused warmUp>' : '<DeferUntilFocused>';
    expect(wrapper).toContain(open);
    if (warmUp === 'signedIn') expect(wrapper).toContain('useAuthStore((s) => !!s.user)');
    expect(wrapper).toContain(`<${screen} />`);
  });

  it('gates the Map warm-up on the shared gate hook, not on sign-in alone', () => {
    const src = read('app/(tabs)/map.tsx');
    const wrapper = src.slice(src.indexOf('export default function MapTab'));
    expect(wrapper).toContain('const warmUp = useMapWarmGate();');
  });

  it('keeps the stale-peer sweep running from launch, outside the deferred Map screen', () => {
    const src = read('app/(tabs)/map.tsx');
    const wrapper = src.slice(src.indexOf('export default function MapTab'));
    expect(wrapper).toContain('sweepStale(Date.now())');
    expect(src.slice(0, src.indexOf('export default function MapTab'))).not.toContain('sweepStale(Date.now())');
  });

  it('keeps saving the offline basemap and site plan from launch, outside the deferred Map screen', () => {
    const src = read('app/(tabs)/map.tsx');
    const at = src.indexOf('function useLaunchOfflineCache');
    expect(at).toBeGreaterThan(src.indexOf('function MapScreen'));
    const hook = src.slice(at, src.indexOf('export default function MapTab'));
    expect(hook).toContain('hasOfflineBasemap(mapConfig)');
    expect(hook).toContain('isBasemapRemoved(pmtilesUrl)');
    expect(hook).toContain('checkArchiveSpace(pmtilesUrl)');
    expect(hook).toContain('ensureBasemapCached(pmtilesUrl)');
    expect(hook).toContain('extractSiteplan(mapConfig)');
    expect(hook).toContain('isBasemapRemoved(siteplanUrl)');
    expect(hook).toContain('ensureBasemapCached(siteplanUrl)');
    expect(src.slice(src.indexOf('export default function MapTab'))).toContain('useLaunchOfflineCache();');
  });

  it('keeps the Lineup tab eager and the push and Android channel setup in the root layout', () => {
    expect(read('app/(tabs)/index.tsx')).not.toContain('DeferUntilFocused');
    const root = read('app/_layout.tsx');
    expect(root).toContain('usePushTokenRotation');
    expect(root).toContain('ensureAndroidChannels');
  });

  it('mounts on first focus and, when asked, after an idle warm-up', () => {
    const src = read('components/DeferUntilFocused.tsx');
    expect(src).toContain('useFocusEffect(useCallback(() => setSeen(true), []))');
    expect(src).toContain('requestIdleCallback');
    expect(src).toContain('return seen ?');
    expect(src).toContain('backgroundColor: t.colors.bg.primary');
  });
});
