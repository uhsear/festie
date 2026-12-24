import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { spacing } from '@festie/shared/tokens';

const src = readFileSync(join(__dirname, '..', 'components/OfflineMap.tsx'), 'utf8').split(String.fromCharCode(13)).join('');

describe('OfflineMap audit source guards', () => {
  it('offers a retry after a load failure instead of latching the fallback', () => {
    expect(src).toContain('const retryMap = useCallback');
    expect(src).toContain("applyRecovery({ type: 'retry' })");
    expect(src).toContain('label={RETRY_LABEL}');
    expect(src).toContain('accessibilityLabel="Try again to load the map"');
    expect(src).toContain("The map didn't load.");
  });

  it('remounts the WebView once on a lost renderer or load failure before showing the banner', () => {
    expect(src).toContain('key={webviewKey}');
    expect(src).toContain('onRenderProcessGone={handleLoadFailure}');
    expect(src).toContain('onContentProcessDidTerminate={handleLoadFailure}');
    expect(src).toContain('onError={handleLoadFailure}');
    expect(src).toContain('onHttpError={handleLoadFailure}');
    // the budget, timer gate and retry reset live in lib/mapLoadRecovery (unit-tested there)
    expect(src).toContain("applyRecovery({ type: 'timeout'");
  });

  it('replays one-shot framing and disarms placement when the document reloads', () => {
    const ready = src.slice(src.indexOf("msg.type === 'ready'"), src.indexOf("msg.type === 'pursue-select'"));
    expect(ready).toContain('fitBoundsRef.current = false');
    expect(ready).toContain('framedSosRef.current = new Set()');
    expect(ready).toContain('setPlacing(false)');
    // refs must be declared before the onMessage callback that uses them
    expect(src.indexOf('const fitBoundsRef')).toBeLessThan(src.indexOf('const onMessage'));
    expect(src.indexOf('const framedSosRef')).toBeLessThan(src.indexOf('const onMessage'));
  });

  it('fallback list clears the native tab bar and hides the crew-only empty copy from guests', () => {
    expect(src).toContain('paddingBottom: bottomPad + bottomInset');
    expect(src).toContain('{!hasAny && onSetMeetingPoint ? (');
  });

  it('pursue bar keeps distance and ETA on their own line with a real close target', () => {
    const bar = src.slice(src.indexOf('<View style={styles.pursueBody}>'), src.indexOf('styles.pursueClose'));
    expect(bar).toContain('style={styles.pursueName} numberOfLines={1}');
    expect(bar).not.toContain('<Text style={styles.pursueName}>');
    const close = src.slice(src.indexOf('  pursueClose: {'), src.indexOf('  noticeClose: {'));
    expect(close).toContain('minWidth: 44');
    expect(close).toContain('minHeight: 44');
  });

  it('offline list shows stages and amenities, each opening the compass', () => {
    expect(src).toContain('listedStages.map(');
    expect(src).toContain('amenityGroups');
    expect(src).toContain('group.map(');
    expect(src).toContain('compassHref(pin.label, { latitude: pin.latitude, longitude: pin.longitude })');
    expect(src).toContain('<EmptyState');
  });

  it('pursue bar is one stop that is not a live region and opens the compass for every target', () => {
    const bar = src.slice(src.indexOf('style={[styles.pursueBar'), src.indexOf('styles.pursueClose'));
    expect(bar).not.toContain('accessibilityLiveRegion');
    expect(bar).toContain('compassHref(liveTarget.label, liveTarget.coord)');
    expect(src).not.toMatch(/hitSlop=\{\{ top: 1[02]/);
  });

  it('placement hint is announced and may wrap to two lines', () => {
    expect(src).toContain('announceForAccessibility(PLACEMENT_ANNOUNCEMENT)');
    expect(src).toMatch(/mapHintText\} numberOfLines=\{2\}/);
  });

  it('recenter reuses the shared watch fix and no longer runs a one-shot GPS request', () => {
    expect(src).not.toContain('getCurrentPositionAsync');
    expect(src).not.toContain('setLocating');
    expect(src).toContain('const [pendingRecenter, setPendingRecenter]');
    expect(src).toContain('interactive && (nearestNotice || pendingNearest || pendingRecenter || farNoticeM !== null)');
  });

  it('pushes the self position into the document', () => {
    expect(src).toContain('window.__festieSetSelf');
  });

  it('a card or pursue pick cancels a pending Nearest', () => {
    const select = src.slice(src.indexOf('const selectPin = useCallback'), src.indexOf('Close a card whose pin'));
    expect(select).toContain('setPendingNearest(null)');
    const pursue = src.slice(src.indexOf("msg.type === 'pursue-select'"), src.indexOf("msg.type === 'place-select'"));
    expect(pursue).toContain('setPendingNearest(null)');
  });

  it('the Nearest notice can be dismissed', () => {
    expect(src).toContain('accessibilityLabel={MAP_COPY.dismiss}');
  });

  it('FABs use the same platform inset rule as the SOS FAB', () => {
    expect(src).toContain("const fabInset = (Platform.OS === 'ios' ? insets.bottom : 0) + bottomInset;");
    expect(src).toContain('styles.dropPinButton.bottom + fabInset');
    expect(src).toContain('styles.recenterFab.bottom + fabInset');
  });

  it('stacks SOS, locate and add point on one centre line with 12 pt gaps', () => {
    const style = (name: string, prop: string): number => {
      const block = src.slice(src.indexOf(`  ${name}: {`));
      const value = new RegExp(`\\n    ${prop}: (.+),\\n`).exec(block.slice(0, block.indexOf('\n  },')))![1];
      return new Function('t', `return ${value};`)({ spacing });
    };
    const sos = { top: spacing[2] + 64, centre: spacing[4] + 32 };
    // The same gap as the docked row on Crew, so SOS does not move between the tabs.
    const control = readFileSync(join(__dirname, '../components/SosControl.tsx'), 'utf8');
    expect(control).toContain('const BOTTOM_GAP = spacing[2];');
    expect(control).toMatch(/docked: \{[^}]*paddingBottom: t\.spacing\[2\],/);
    expect(style('recenterFab', 'bottom') - sos.top).toBe(12);
    expect(style('dropPinButton', 'bottom') - (style('recenterFab', 'bottom') + style('recenterFab', 'height'))).toBe(12);
    expect(style('recenterFab', 'right') + style('recenterFab', 'width') / 2).toBe(sos.centre);
    expect(style('dropPinButton', 'right') + style('dropPinButton', 'minWidth') / 2).toBe(sos.centre);
  });
});

describe('map GPS watch lifecycle', () => {
  it('stops the location watch when the Map screen loses focus', () => {
    const src = readFileSync(join(__dirname, '../components/OfflineMap.tsx'), 'utf8');
    expect(src).toMatch(/useFocusEffect\(\s*useCallback\(\(\) => \{[\s\S]*?return \(\) => \{\s*focusedRef\.current = false;\s*watchSubRef\.current\?\.remove\(\);/);
  });

  it('wires resume, background stop and the permission rule through lib/mapGps', () => {
    const src = readFileSync(join(__dirname, '../components/OfflineMap.tsx'), 'utf8');
    expect(src).toContain('void enableLocation(true)');
    expect(src).toContain('foregroundPermission(auto, {');
    expect(src).toContain("if (action === 'stop') {");
    expect(src).toMatch(/if \(!liveNow\(\)\) \{\s*sub\.remove\(\);/);
  });

  it('drops pending taps when an automatic resume is refused and keeps user taps on the prompting path', () => {
    const src = readFileSync(join(__dirname, '../components/OfflineMap.tsx'), 'utf8');
    const refused = src.slice(src.indexOf("if (auto && status !== 'granted')"), src.indexOf("if (status !== 'granted') {"));
    expect(refused).toContain('setPendingRecenter(false)');
    expect(refused).toContain('setPendingNearest(null)');
    expect(refused).toContain('setFarNoticeM(null)');
    const retry = src.slice(src.indexOf('const retryLocation'), src.indexOf('const openLocationSettings'));
    expect(retry).toContain('void enableLocation();');
    const locate = src.slice(src.indexOf('const locate = useCallback'), src.indexOf('useEffect(', src.indexOf('const locate = useCallback')));
    expect(locate).toContain('else void enableLocation();');
    expect(locate).toContain('retryLocation()');
  });

  it('says a festival has no map once: the banner carries only download advice, the body note owns the message', () => {
    expect(src).not.toContain('noMapYet');
    expect(src).not.toContain('has no offline map');
    expect(src).toContain('{fallbackBanner ? (');
    expect(src).toContain('phase !== \'fallback\' || !(loadFailed || remotePmtilesUrl || !canRenderMap)');
    expect(src).toContain("This festival isn't mapped yet.");
  });
});
