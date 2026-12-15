import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

describe('design sweep r6: mobile picks (source-level guards)', () => {
  it('omits the stage when it is unknown instead of drawing "Stage" (R6-30)', () => {
    const src = read('app/(tabs)/picks.tsx');
    expect(src).not.toContain("|| 'Stage'");
  });

  it('Back tests the derived plan list, not stale state (R6-32)', () => {
    const src = read('app/(tabs)/picks.tsx');
    const block = src.slice(src.indexOf("addEventListener('hardwareBackPress'"));
    expect(block).toContain('if (activePlanList)');
    expect(src.indexOf('const activePlanList')).toBeLessThan(src.indexOf("addEventListener('hardwareBackPress'"));
  });

  it('shows controls only with picks and puts offline card, bulk panel, Listen below the rows (R6-33)', () => {
    const src = read('app/(tabs)/picks.tsx');
    expect(src).toMatch(/const controlsRow =\s+stats\.total > 0/);
    expect(src).toContain('ListFooterComponent={picksFooter}');
    const header = read('components/picks/PicksHeader.tsx');
    expect(header).not.toContain('OfflineReadinessCard');
    expect(header).not.toContain('bulkPanel');
    expect(header).not.toContain('listenSection');
  });

  it('meet-up location and walk text can wrap (R6-34)', () => {
    const src = read('components/PlanRows.tsx');
    const walk = src.slice(src.indexOf('export function WalkRow'), src.indexOf('export function GapRow'));
    expect(walk).not.toContain('numberOfLines={1}');
    const meet = src.slice(src.indexOf('export function MeetRow'), src.indexOf('export function PlanListRow'));
    expect(meet).toContain('numberOfLines={3}');
  });

  it('reports a Spotify link that will not open (R6-39)', () => {
    expect(read('components/picks/PicksListenSection.tsx')).toContain('Couldn’t open Spotify.');
  });

  it('one search placeholder, named by view (R6-41)', () => {
    const src = read('components/picks/PicksSearchField.tsx');
    expect(src).toContain('placeholder="Search artist or stage"');
    expect(src).toContain("'Search reminders'");
    expect(src).toContain("'Search notes'");
  });

  it('chips say they filter and Share has a name and guest hint (R6-42)', () => {
    expect(read('components/picks/StatChip.tsx')).toContain('`Filter: ${label}, ${count} ${unit}`');
    const header = read('components/picks/PicksHeader.tsx');
    expect(header).toContain('accessibilityLabel={COPY.picks.share}');
    expect(header).toContain("'Sign in required'");
  });
});
