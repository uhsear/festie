// Source-level guards for the design-sweep round 5 offline map, compass and nudge fixes (no RN renderer in mobile vitest).
import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const map = read('components/OfflineMap.tsx');
const compass = read('components/MeetingPointCompass.tsx');
const whereTo = read('components/guide/WhereToSheet.tsx');
const nudge = read('components/PeerNudge.tsx');
const doc = read('lib/mapDocument.ts');

describe('R5 offline map, compass and nudge', () => {
  it('inks the armed placement pill for a filled aqua surface', () => {
    expect(map).toContain('color={placing ? t.colors.text.onLightAccent : t.colors.accent.aqua}');
    const active = map.slice(map.indexOf('  dropPinTextActive: {'), map.indexOf('  fallbackContent: {'));
    expect(active).toContain('onLightAccent');
    expect(active).not.toContain('onAccent,');
  });

  it('puts the chip row above the map, not over it, so no chip needs a cue', () => {
    const row = map.slice(map.indexOf('style={styles.chipRow}'), map.indexOf('<View style={styles.mapArea}>'));
    expect(row).toContain('chooseAmenity(type)');
    expect(map.indexOf('<View style={styles.mapArea}>')).toBeLessThan(map.indexOf('ref={webRef}'));
    const style = map.slice(map.indexOf('  chipRow: {'), map.indexOf('  chipRowContent: {'));
    expect(style).toContain('flexGrow: 0');
    expect(style).not.toContain('absolute');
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

  it('leaves the place you walk to out of "Where to?", so nothing marks it by colour alone', () => {
    expect(whereTo).toContain('places.filter((p) => p.key !== currentKey)');
    expect(read('hooks/useGuide.ts')).toContain('say(`Guiding you to ${name}`)');
  });

  it('builds the amenity groups once, with push', () => {
    expect(map).toContain('group.push(pin)');
    expect(map).not.toContain('[...(amenityGroups.get(key) ?? []), pin]');
  });

  it('names each chip by what it does, marks the chosen one, and cancels placement on Back', () => {
    expect(map).toContain('findsNearest(type) ? MAP_COPY.nearestWayLabel(name) : `Show ${name} on map`');
    expect(map).toContain('accessibilityState={{ selected: on }}');
    expect(map).not.toContain("on ? 'Hide' : 'Show'");
    expect(map).toContain('const overlayOpen = placing || !!place || pursue !== null;');
    expect(map).toContain('if (placing) togglePlacement();');
  });

  it('has one scrolling chip row with no caption and no chevron', () => {
    expect(map.match(/<ScrollView\b/g)).toHaveLength(1);
    expect(map).toMatch(/<ScrollView\s+horizontal/);
    expect(map).not.toContain('MAP_COPY.nearest}');
    expect(map).not.toContain('chevron-forward');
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

  it('brings the place card in and out, and leaves the way bar and notices in their first frame', () => {
    const slot = map.slice(map.indexOf('<View key={cardSeq} style={styles.topSlot}'), map.indexOf('styles.noticeRow'));
    const card = slot.slice(slot.indexOf('<Animated.View'), slot.indexOf('<MapPlaceCard'));
    expect(map.match(/<Animated\./g)).toHaveLength(1);
    expect(card).toContain(
      'entering={reduceMotion ? undefined : place.swap ? FadeIn.duration(motionDuration.fast) : FadeInUp.duration(motionDuration.med)}',
    );
    expect(card).toContain('exiting={reduceMotion ? undefined : FadeOut.duration(motionDuration.fast)}');
    // One card replacing another only fades.
    expect(map).toContain('setPlace((open) => ({ ...placeFromPin(pin), swap: open !== null }));');
  });

  it('ticks for a tapped marker only, not for a card the app opens', () => {
    const tap = map.slice(map.indexOf("msg.type === 'place-select'"), map.indexOf("msg.type === 'camera-away'"));
    expect(tap).toContain('haptics.select();');
    expect(map.match(/haptics\./g)).toHaveLength(1);
  });
});
