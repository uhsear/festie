// Source-level guards for the place card's two-button action row (no RN renderer in mobile vitest).
import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const card = read('components/MapPlaceCard.tsx');
const head = card.slice(card.indexOf('styles.head'), card.indexOf('styles.actions'));

describe('map place card layout', () => {
  it('has only the Show the way and Set as meeting point buttons', () => {
    expect(card.match(/<Button\b/g)).toHaveLength(2);
    expect(card).not.toContain('label={MAP_COPY.share}');
  });

  it('shares from a named 44 pt icon button in the head, before Close', () => {
    expect(head).toMatch(
      /onPress=\{share\}\s+style=\{styles\.iconButton\}\s+accessibilityRole="button"\s+accessibilityLabel=\{MAP_COPY\.share\}/,
    );
    expect(head).toContain('name="share-outline" size={t.iconSize.md} color={t.colors.text.secondary}');
    expect(head.indexOf('onPress={share}')).toBeLessThan(head.indexOf('onPress={onClose}'));
    expect(card).toMatch(/iconButton: \{\s*width: 44,\s*height: 44,/);
  });

  it('leaves out a kind that repeats the name, on screen and when spoken', () => {
    expect(card).toContain('place.kindLabel.trim().toLowerCase() === place.name.trim().toLowerCase()');
    expect(card).toContain("[place.name, kind].filter(Boolean).join(', ')");
    expect(card).toMatch(/\{kind \? \(\s*<Text style=\{styles\.kind\}/);
  });
});
