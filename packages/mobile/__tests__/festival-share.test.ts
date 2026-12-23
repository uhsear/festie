// Source-level guards for T50 packet t50-mobile-share-festival.
import { read } from './read-source';


describe('T50 mobile festival share', () => {
  const src = read('components/FestivalList.tsx');

  it('builds the festival page link with the shared copy and guards on the slug', () => {
    expect(src).toContain('buildFestivalPageUrl(');
    expect(src).toContain('FESTIVAL_SHARE_COPY.a11y(');
    expect(src).toContain('FESTIVAL_SHARE_COPY.text(');
    expect(src).toContain('festival.slug');
    expect(src).toContain("buildFestivalPageUrl(shareSlug, undefined, 'share-festival')");
  });

  it('uses the system share sheet and a wrapping action row', () => {
    expect(src).toMatch(/import \{[^}]*\bShare\b[^}]*\} from 'react-native'/);
    expect(src).toContain('icon="share-outline"');
    expect(src).toContain('flexWrap');
  });

  const card = src.slice(src.indexOf('function FestivalCard'), src.indexOf('function PastFestivalsRow'));

  it('shows no status badge on a card, but still speaks the status', () => {
    expect(src).not.toMatch(/statusBadge|hideStatus|badge/i);
    expect(card).toContain('FESTIVAL_STATUS_LABEL[status]');
  });

  it('keeps Follow and Share inside the card as siblings of its pressable', () => {
    expect(card).toMatch(/<View\s+style=\{\[styles\.card,/);
    expect(card.match(/<AppPressable/g)).toHaveLength(1);
    expect(card.indexOf('</AppPressable>')).toBeLessThan(card.indexOf('<FollowButton'));
    expect(card.indexOf('</AppPressable>')).toBeLessThan(card.indexOf('<Button'));
  });

  it('draws no action row on the cards of the Past view', () => {
    expect(card).toContain('{showActions && (followable || festival.slug) ? (');
    expect(src).toContain('showActions={!showPast}');
  });

  it('shows and speaks the venue only', () => {
    expect(card).toContain('{festivalVenue(festival.location)}');
    expect(card).toMatch(/const a11yLabel = \[.*, dateRange, festival\.location && festivalVenue\(festival\.location\)\]/);
  });

  it('names Past festivals without a second line', () => {
    const pastRow = src.slice(src.indexOf('function PastFestivalsRow'), src.indexOf('function CurrentFestivalRow'));
    expect(pastRow).toContain('accessibilityLabel={ARCHIVE_COPY.pickerSection}');
    expect(pastRow.match(/<Text/g)).toHaveLength(1);
    expect(src).not.toContain('pastRowHint');
  });

  it('starts the list with the open festival when the list does not hold it, and only closes on a tap', () => {
    expect(src).toMatch(
      /currentFestivalId && currentFestivalName && !query\.trim\(\) && !festivals\.some\(\(f\) => f\.id === currentFestivalId\)/,
    );
    // Built after the Past view has returned, and placed before every other row.
    expect(src.indexOf('const currentRow: ListRow[]')).toBeGreaterThan(src.indexOf("{ kind: 'back', key: 'past-back' }"));
    expect(src).toContain('return [...currentRow, ...staleError,');
    expect(src).toContain('<CurrentFestivalRow name={item.name} onPress={() => onSelected?.()} />');
    const row = src.slice(src.indexOf('function CurrentFestivalRow'), src.indexOf('function ListSeparator'));
    expect(row).toContain("accessibilityLabel={`${name}, you're viewing this`}");
    expect(row).toContain('accessibilityState={{ selected: true }}');
    expect(row).toContain('checkmark-circle');
    expect(src).not.toContain('Open now');
  });
});
