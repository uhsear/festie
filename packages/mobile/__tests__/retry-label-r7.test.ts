import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RETRY_ALL_LABEL, RETRY_LABEL } from '@festie/shared/constants/retryCopy';

const root = join(__dirname, '..');
const owned = [
  'components/CrewActivity.tsx',
  'components/set-detail/NoteStatus.tsx',
  'components/admin/PickInsight.tsx',
  'app/admin/crews.tsx',
  'app/admin/publish-requests.tsx',
  'components/OfflineReadinessCard.tsx',
  'app/(tabs)/crew.tsx',
  'app/admin/index.tsx',
  'components/CaughtNowCard.tsx',
  'components/ErrorBoundary.tsx',
  'components/OfflineBanner.tsx',
  'components/StaleRow.tsx',
  'components/crew/CrewPlanTab.tsx',
  'components/OfflineMap.tsx',
];

describe('R6gaps-70: one retry label', () => {
  it('is Try again', () => {
    expect(RETRY_LABEL).toBe('Try again');
    expect(RETRY_ALL_LABEL).toBe('Try again for all');
  });
  it.each(owned)('%s has no literal Retry button label and uses RETRY_LABEL', (file) => {
    const src = readFileSync(join(root, file), 'utf8');
    expect(src).not.toMatch(/label="Retry( map)?"|>Retry all<|'Retry all'|label: 'Retry'|>Retry<|`Retry |accessibilityLabel="Retry"|^\s+Retry$/m);
    expect(src).toContain("from '@festie/shared/constants/retryCopy'");
    expect(src).toContain('RETRY_LABEL');
  });
});
