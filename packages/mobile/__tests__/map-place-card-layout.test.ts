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

  it('keeps Show the way the only filled button, inside a neutral frame', () => {
    expect(card.match(/variant="\w+"/g)).toEqual(['variant="utility"']);
    expect(card).toContain('borderColor: t.colors.border.default,');
  });

  it('shows no location line while location is idle', () => {
    expect(card).toContain("geoState === 'idle' || geoState === 'on' ? null : (");
  });

  it('hides the actions, walk line and location line on an archived festival', () => {
    expect(card).toContain('const readOnly = useFestivalReadOnly();');
    expect(card).toContain('{readOnly ? null : walkLine ? (');
    expect(card).toMatch(/\{readOnly \? null : \(\s*<View style=\{styles\.actions\}>/);
  });

  it('opens the set from each now and next row', () => {
    expect(card).toContain('router.push(`/set/${row.id}`)');
    expect(card).toContain('accessibilityLabel={row.line + row.when}');
  });

  it('gives the set rows the full card width, keeping only the name lines beside the icons', () => {
    expect(card).toMatch(/headButtons: \{\s*position: 'absolute',/);
    expect(card).toMatch(/title: \{[^}]*paddingRight: HEAD_BUTTONS_WIDTH,/);
    expect(card).toMatch(/kind: \{[^}]*paddingRight: HEAD_BUTTONS_WIDTH,/);
    expect(card).not.toMatch(/(lines|setRow): \{[^}]*paddingRight/);
    // A short head would let the first row or the location prompt slide under the icons.
    expect(card).toContain('(setRows.length > 0 || !kind) && styles.titleClearsButtons');
  });

  it('puts the set time under the artist at large text', () => {
    expect(card).toContain('const largeText = useLargeText();');
    expect(card).toContain('style={largeText ? styles.setLabelStacked : styles.setLabel}');
    expect(card).toContain('{largeText ? row.when.slice(2) : row.when}');
  });

  it('leaves out a kind that repeats the name, on screen and when spoken', () => {
    expect(card).toContain('place.kindLabel.trim().toLowerCase() === place.name.trim().toLowerCase()');
    expect(card).toContain("[place.name, kind].filter(Boolean).join(', ')");
    expect(card).toMatch(/\) : kind \? \(\s*<Text style=\{styles\.kind\}/);
  });
});
