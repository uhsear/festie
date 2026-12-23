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
});
