// Source-level guards for the design-sweep round 3 map and find-friend fixes (no RN renderer in mobile vitest).
import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const map = read('components/OfflineMap.tsx');
const card = read('components/MapPlaceCard.tsx');
const live = read('components/CrewLiveLocation.tsx');
const banner = read('components/LiveShareBanner.tsx');

describe('R3 map and find-friend', () => {
  it('announces the place card when a marker tap opens it', () => {
    expect(card).toContain('announceForAccessibility(');
  });

  it('keeps the way bar honest about a stale or vanished peer', () => {
    expect(map).toContain('staleNote');
    expect(map).toContain('FIND_FRIEND_COPY.peerGoneTitle(peerGoneName)');
  });

  it('uses the caption role, not micro, for chip labels and the placement hint', () => {
    for (const name of ['nearestChipText', 'filterChipText', 'mapHintText']) {
      expect(map).toMatch(new RegExp(`${name}: \\{\\s*\\.\\.\\.typeStyle\\('caption'`));
    }
  });

  it('passes the capped system font scale to the map document', () => {
    expect(map).toContain('Math.min(fontScale, MAX_FONT_SCALE)');
  });

  it('keeps the live-share countdown out of an alert role', () => {
    for (const src of [live, banner]) expect(src).not.toContain('accessibilityRole="alert"');
  });

  it('uses AppPressable, not TouchableOpacity, for the map controls', () => {
    for (const src of [map, card, live, banner]) expect(src).not.toContain('TouchableOpacity');
  });
});
