// Decision R6gaps-64: a failed refresh over cached data shows one quiet row on schedule and picks.
import { read } from './read-source';

describe('StaleRow', () => {
  const row = read('components/StaleRow.tsx');

  it('reads the shared sentence and keeps a polite live region mounted', () => {
    expect(row).toContain("from '@festie/shared/constants/statusRowCopy'");
    expect(row).toContain('STATUS_ROW_COPY.staleRefresh');
    expect(row).toContain('accessibilityLiveRegion="polite"');
    expect(row).not.toMatch(/<View[^>]*accessibilityLiveRegion/);
    expect(row).toContain('onPress={onRetry}');
    expect(row).toContain('label={RETRY_LABEL}');
  });

  it('is rendered under the header on the Schedule and Picks tabs, wired to their refresh', () => {
    for (const tab of ['app/(tabs)/index.tsx', 'app/(tabs)/picks.tsx']) {
      const src = read(tab);
      expect(src).toContain('<StaleRow show={refreshFailed} onRetry={handleRefresh} />');
      expect(src).toContain('useFestivalDataStore((s) => s.refreshFailed)');
      expect(src.indexOf('<StaleRow')).toBeGreaterThan(src.indexOf('<ScreenHeader'));
    }
  });

  it('stays away while the offline bar says the same', () => {
    expect(row).toContain('{show && !offline ? (');
  });

  it('shares the sentence with web StaleNote', () => {
    expect(read('../shared/src/constants/statusRowCopy.ts')).toContain("Couldn't refresh. Showing saved data.");
  });
});
