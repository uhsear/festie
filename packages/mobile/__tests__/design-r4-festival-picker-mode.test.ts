import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('design sweep r4: festival picker and festival mode', () => {
  const list = read('components/FestivalList.tsx');
  const surface = read('components/NowSurface.tsx');
  const weather = read('components/WeatherStrip.tsx');

  it('keeps the past search below the back and heading rows, visible while a query is set', () => {
    expect(list).toContain("kind: 'search'");
    expect(list).toContain("query.trim() !== ''");
    expect(list).toContain('searchable && !showPast ? searchBox');
  });

  it('refetches the archive on every open and dismisses the keyboard on scroll', () => {
    expect(list).not.toContain('if (!archivedLoaded) loadArchivedFestivals');
    expect(list).toContain("keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}");
  });

  it('uses sentence case, says nothing for set times, and announces the match count', () => {
    expect(list).toContain('ARCHIVE_COPY.searchPast');
    expect(list).not.toContain('`Search ${ARCHIVE_COPY.pickerSection}`');
    expect(list).toContain("scheduleProgress !== 'times'");
    expect(list).toContain('announceForAccessibility');
  });

  it('titles the picker groups with the shared section label', () => {
    expect(list).toContain('<SectionLabel style={styles.sectionHeading}>{item.label}</SectionLabel>');
    expect(list).not.toContain('seriesHeading');
  });

  it('offers an invite instead of a map for a crew of one', () => {
    expect(surface).toContain('Invite your crew');
  });

  it('labels the hourly strip and fits six hours', () => {
    expect(weather).toContain('accessibilityLabel="Hourly forecast"');
    expect(weather).toContain('flex: 1');
  });
});
