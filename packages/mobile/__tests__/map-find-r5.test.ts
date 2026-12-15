// Source-level guards for the design-sweep round 5 offline map, compass and nudge fixes (no RN renderer in mobile vitest).
import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const map = read('components/OfflineMap.tsx');
const compass = read('components/MeetingPointCompass.tsx');
const compassScreen = read('app/compass.tsx');
const nudge = read('components/PeerNudge.tsx');
const doc = read('lib/mapDocument.ts');

describe('R5 offline map, compass and nudge', () => {
  it('inks the armed placement pill for a filled aqua surface', () => {
    expect(map).toContain('color={placing ? t.colors.text.onLightAccent : t.colors.accent.aqua}');
    const active = map.slice(map.indexOf('  dropPinTextActive: {'), map.indexOf('  fallbackContent: {'));
    expect(active).toContain('onLightAccent');
    expect(active).not.toContain('onAccent,');
  });

  it('explains hidden amenities with a polite, non-blocking zoom cue', () => {
    expect(map).toContain("msg.type === 'amenity-zoom'");
    expect(map).toContain('hasAmenities && authoringMode === \'off\' && amenitiesZoomHidden');
    const cue = map.slice(map.indexOf('styles.zoomCue, {'), map.indexOf('{OFFLINE_MAP_COPY.zoomForAmenities}'));
    expect(cue).toContain('pointerEvents="none"');
    expect(cue).toContain('accessibilityLiveRegion="polite"');
  });

  it('lets the offline list ask for a fix, with Settings after a refusal', () => {
    expect(map).toContain('label="Show distances"');
    expect(map).toContain('!selfCoord && hasPlaces');
    expect(map).toContain('onPress={openLocationSettings}');
  });

  it('announces live-region-only states on iOS', () => {
    for (const call of [
      "useAnnounceIos(phase === 'loading' ? 'Loading map' : null)",
      'useAnnounceIos(fallbackBanner)',
      'FIND_FRIEND_COPY.peerGoneTitle(peerGoneName) : null)',
    ]) {
      expect(map).toContain(call);
    }
    expect(nudge).toContain('useAnnounceIos(message)');
    expect(compass).toContain('useAnnounceIos(');
  });

  it('checks Location Services in the compass and offers the system switch', () => {
    expect(compass).toContain('Location.hasServicesEnabledAsync()');
    expect(compass).toContain('Location.enableNetworkProviderAsync()');
    expect(compass).toContain('MAP_COPY.tryAgain');
    expect(compass).not.toContain('label="Try again"');
  });

  it('scrolls the compass states and caps the remaining text', () => {
    expect(compass).toContain('<ScrollView contentContainerStyle={styles.container} nestedScrollEnabled>');
    expect(compass).toContain('<ScrollView contentContainerStyle={styles.stateScroll} nestedScrollEnabled>');
    expect(compass).not.toMatch(/<Text style=\{styles\.(stateBody|honest)\}>/);
  });

  it('marks the selected compass chip with a check, not colour alone', () => {
    expect(compassScreen).toContain('name="checkmark-circle"');
    expect(compassScreen).toContain('styles.chipLabelSelected');
  });

  it('builds the amenity groups once, with push', () => {
    expect(map).toContain('group.push(pin)');
    expect(map).not.toContain('[...(amenityGroups.get(key) ?? []), pin]');
  });

  it('uses a stable amenity filter name and cancels placement on Back', () => {
    expect(map).toContain('`Show ${name} on map`');
    expect(map).not.toContain("on ? 'Hide' : 'Show'");
    expect(map).toContain('const overlayOpen = placing || !!place || pursue !== null;');
    expect(map).toContain('if (placing) togglePlacement();');
  });

  it('cues overflow in the chip bar', () => {
    expect(map).toContain('chipBar.contentW > chipBar.viewW + chipBar.x + 8');
  });

  it('explains a disabled nudge and keeps the stale chip readable in the map document', () => {
    expect(nudge).toContain('{!crewId ?');
    expect(doc).toMatch(/\.festie-chip \{[\s\S]*?font: 600 \$\{px\(12\)\}/);
  });

  it('renders the offline fallback as a virtualized SectionList with a zones text alternative and a pursue nudge', () => {
    expect(map).toContain('<SectionList');
    expect(map).not.toContain('<ScrollView style={styles.screen} contentContainerStyle={[styles.fallbackContent');
    expect(map).toContain('MAP_COPY.zonesHeading');
    expect(map).toContain('<PursueNudge');
    expect(map).toContain("useNudge(crewId, userId, name)");
    expect(map).toContain('accessibilityLabel={MAP_COPY.showMyLocation}');
  });
});
