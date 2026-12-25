// Source-level guards for the design-sweep round 4 map and find-friend fixes (no RN renderer in mobile vitest).
import { describe, expect, it } from 'vitest';
import { DOCK_NOW, mapDockInput } from '@festie/shared/test-fixtures/mapDockInput';
import { buildMapDock } from '@festie/shared/utils/mapDock';
import { read } from './read-source';

const map = read('components/OfflineMap.tsx');
const find = read('components/crew/CrewFindTab.tsx');
const live = read('components/CrewLiveLocation.tsx');
const banner = read('components/LiveShareBanner.tsx');
const compass = read('components/MeetingPointCompass.tsx');
const guide = read('hooks/useGuide.ts');
const doc = read('lib/mapDocument.ts');

describe('R4 map and find-friend', () => {
  it('has no Open map row on Find, because the Map tab does the same', () => {
    expect(find).not.toContain('crew-action-map');
    expect(find).not.toContain('TouchableOpacity');
  });

  it('announces the pursue target once instead of re-reading every fix', () => {
    expect(map).toContain('`Showing the way to ${pursueName}`');
    expect(map).toContain('<Text style={styles.pursueLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>');
  });

  it('closes the place card and pursue bar on Android back and returns screen-reader focus', () => {
    expect(map).toContain("BackHandler.addEventListener('hardwareBackPress'");
    expect(map).toContain('AccessibilityInfo.setAccessibilityFocus(node)');
    expect(map).toContain('onClose={closePlace}');
  });

  it('returns focus through a native view, because findNodeHandle throws on a WebView ref', () => {
    // A WebView ref is a plain object of methods. React Native has no node for it, and the throw closed the app.
    const webViewRefs = [...map.matchAll(/const (\w+) = useRef<WebView\b/g)].map((m) => m[1]);
    expect(webViewRefs).toContain('webRef');
    for (const ref of webViewRefs) expect(map).not.toContain(`findNodeHandle(${ref}.current`);
    expect(map).toContain('const node = findNodeHandle(screenRef.current);');
    expect(map).toContain('<View ref={screenRef} collapsable={false} style={styles.screen}>');
  });

  it('gives loading and failure states a role, and the armed toggle an aqua fill', () => {
    expect(map).toContain('accessibilityRole="progressbar"');
    expect(map).toContain("accessibilityRole={loadFailed ? 'alert' : undefined}");
    const armed = map.slice(map.indexOf('  dropPinButtonActive: {'), map.indexOf('  dropPinText: {'));
    expect(armed).not.toContain('coral');
  });

  it('starts the FAB label with its visible text', () => {
    expect(map).toContain("'Add meeting point'");
    expect(map).not.toContain('Add a meeting point on the map');
  });

  it('explains the list fallback when offline and has no zoom cue', () => {
    expect(map).toContain('The map needs signal.');
    expect(map).not.toContain('OFFLINE_MAP_COPY');
    expect(map).not.toMatch(/zoomCue|amenity-zoom/);
    expect(doc).not.toMatch(/amenity-zoom|festie-amenity-hidden/);
    expect(map).not.toContain('Showing your saved meeting points');
  });

  it('shows distance instead of raw coordinates and headers for every fallback group', () => {
    expect(map).not.toContain('toFixed(5)');
    for (const h of ["add('SOS'", "add('Crew locations'", "add('Meeting points'", 'add(`Amenities · ${category}`']) {
      expect(map).toContain(h);
    }
  });

  it('wraps the live-share banner and caps its text', () => {
    expect(banner).toContain("flexWrap: 'wrap'");
    expect(banner).toContain('<Text style={styles.bannerText} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>');
  });

  it('shows one live-share strip on the Map and Crew tabs, announced by the crew card only', () => {
    expect(live).toContain('<LiveShareBanner />');
    // The map says it in its header and its dock, so a banner over it would be a second strip.
    const share = { expiresAt: new Date(DOCK_NOW + 40 * 60_000).toISOString(), paused: false };
    // The share runs on without signal, so the words stay.
    for (const offline of [false, true]) expect(buildMapDock(mapDockInput({ share, offline })).sharing).toBe('Sharing your spot, 40 min left');
    const { status, crew } = buildMapDock(mapDockInput({ share, view: { kind: 'crew' } }));
    expect(status).toEqual({ kind: 'sharing', text: 'Sharing your spot, 40 min left' });
    expect(JSON.stringify(crew)).toContain('"do":"stop-sharing"');
    const map = read('app/(tabs)/map.tsx') + read('components/map/FestivalMap.tsx');
    expect(map).not.toContain('<LiveShareBanner');
    expect(map).toContain('sharing={model.sharing}');
    expect(banner).toContain('LIVE_SHARE_COPY.lockedOffSub');
    expect(live).toContain('announceForAccessibility(bannerTitle)');
    for (const src of [banner, read('app/(tabs)/map.tsx')]) expect(src).not.toContain('announceForAccessibility');
  });

  it('keeps map stage and zone labels at the 12px caption floor', () => {
    const stageTag = doc.slice(doc.indexOf('.festie-stage-tag {'), doc.indexOf('.festie-amenity {'));
    const zoneLabel = doc.slice(doc.indexOf('.festie-zone-label {'));
    expect(stageTag).toContain('px(12)');
    expect(zoneLabel.slice(0, 400)).toContain('px(12)');
    expect(stageTag).not.toContain('px(10)');
    expect(zoneLabel.slice(0, 400)).not.toContain('px(10)');
  });

  it('caps the compass display text and announces a target change', () => {
    expect(compass).toContain("maxFontSizeMultiplier={typeScaleCap('display-lg')}");
    expect(compass).toContain('accessibilityRole="progressbar"');
    expect(guide).toContain('say(`Guiding you to ${name}`)');
  });
});
