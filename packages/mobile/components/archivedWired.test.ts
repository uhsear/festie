import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Source-level guards: mobile tests run in plain node with no RN render harness.
const list = readFileSync(join(__dirname, 'FestivalList.tsx'), 'utf8');
const banner = readFileSync(join(__dirname, 'ArchivedBanner.tsx'), 'utf8');
const writeControls = [
  'components/SetCardMobile.tsx',
  'components/ClashCards.tsx',
  'components/ArtistSheetHost.tsx',
  'components/picks/PicksBulkPanel.tsx',
  'components/SetPickMenu.ios.tsx',
  'components/SetPickMenu.android.tsx',
  'app/(tabs)/picks.tsx',
  'components/CrewCheckIn.tsx',
  'components/CrewStatus.tsx',
  'app/(tabs)/map.tsx',
].map((file) => [file, readFileSync(join(__dirname, '..', file), 'utf8')] as const);
const layout = readFileSync(join(__dirname, '..', 'app/_layout.tsx'), 'utf8');

describe('mobile archived festivals', () => {
  it('puts a Past festivals row under the festival list that opens the archive', () => {
    expect(list).toContain('ARCHIVE_COPY.pickerSection');
    expect(list).toContain('testID="festival-past-open"');
    expect(list).toContain('loadArchivedFestivals');
  });

  it('can leave the archive again', () => {
    expect(list).toContain('testID="festival-past-back"');
    expect(list).toContain('setShowPast(false)');
  });

  it('shows the read-only banner from the shared hook and mounts it in the root chrome', () => {
    expect(banner).toMatch(/import \{[^}]*useFestivalReadOnly[^}]*\} from '@festie\/shared\/hooks'/);
    expect(banner).toContain('ARCHIVE_COPY.banner');
    expect(layout).toContain('<ArchivedBanner');
  });

  it('searches both views with the shared filter, and shows load, error and no-match feedback', () => {
    expect(list).toContain('filterFestivals');
    expect(list).toContain('keyboardShouldPersistTaps="handled"');
    expect(list).toContain('archivedLoading');
    expect(list).toContain('selectErrorBar');
    expect(list).toContain('testID="festival-search-past"');
  });

  it('announces the banner to screen readers on both platforms', () => {
    expect(banner).toContain('accessibilityLiveRegion="polite"');
    expect(banner).toContain('announceForAccessibility');
  });

  it.each(writeControls)('gates the write controls in %s on the shared hook', (_file, source) => {
    expect(source).toMatch(/useFestivalReadOnly/);
  });

  it('imports only @festie/shared subpaths and its own deps', () => {
    for (const source of [list, banner]) {
      expect(source).not.toMatch(/from '(zustand|zod|socket\.io-client)/);
    }
  });
});
