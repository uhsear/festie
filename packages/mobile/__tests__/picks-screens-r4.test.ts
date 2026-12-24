import { describe, it, expect } from 'vitest';
import { read } from './read-source';

// Source-level guards: mobile tests run in plain node with no RN render harness.
describe('design sweep r4 picks screens', () => {
  it('Share sets the return path before sending a guest to sign in (R4-38)', () => {
    expect(read('app/(tabs)/picks.tsx')).toMatch(/setReturnTo\('\/\(tabs\)\/picks'\);\s+router\.push\('\/\(auth\)\/login'\)/);
  });

  it('plan lists clear the group segment and hide the order row (R4-40)', () => {
    expect(read('components/picks/PicksControlsRow.tsx')).toContain('activePlanList ? false :');
    expect(read('app/(tabs)/picks.tsx')).toContain('!myDayMode && !activePlanList');
  });

  it('keeps the list mounted on refresh and searchable with only a plan (R4-43, R4-44)', () => {
    const src = read('app/(tabs)/picks.tsx');
    expect(src).toContain('rows.length === 0 && sets.length === 0');
    expect(src).toContain('hasPlan && searchOpen');
  });

  it('lets state props carry expanded, selected and busy (R4-45, R4-48)', () => {
    expect(read('app/(tabs)/picks.tsx')).not.toContain('double tap to');
    expect(read('components/picks/StatChip.tsx')).not.toContain('filtering');
    expect(read('components/picks/BulkPill.tsx')).toContain('busy }}');
  });

  it('hides Calendar and Save image with no picks, as web does (R4-54, R5-26)', () => {
    // Both live in the share menu, which the title bar leaves out with no picks.
    expect(read('app/(tabs)/picks.tsx')).toMatch(/currentFestival && !noPicks \? \(\s+<PicksShareMenu/);
    expect(read('app/(tabs)/picks.tsx').match(/<PicksShareMenu/g)).toHaveLength(1);
  });

  it('hides the share icon with no picks and offers the scanner in the empty state', () => {
    expect(read('app/(tabs)/picks.tsx')).toMatch(/right=\{\s+currentFestival && !noPicks \?[\s\S]{0,300}\) : undefined/);
    expect(read('components/picks/PicksHeader.tsx')).not.toContain('PicksShareMenu');
    expect(read('app/(tabs)/picks.tsx')).toContain("router.push({ pathname: '/plan-share', params: { tab: 'scan' } })");
  });

  it('sends an ended festival with no picks to the crew tab of the Festival Wrap, not to picking', () => {
    const src = read('app/(tabs)/picks.tsx');
    // The screen it opens is titled Festival Wrap.
    expect(src).toContain('label: COPY.wrap.openNeutral');
    expect(src).toContain("params: { festival: wrapFestivalId, tab: 'crew' }");
    expect(src).toContain('stats.total === 0 && readOnly');
  });

  it('opens the notes or reminders of an ended festival with no picks, and no tap turns them off', () => {
    const src = read('app/(tabs)/picks.tsx');
    expect(src).toMatch(/\? 'notes'\s+: ownPlanList;/);
    expect(src).toContain('cur === kind && !planListPinned ? null : kind');
    expect(read('components/picks/PicksSummaryRow.tsx')).toMatch(
      /if \(planListPinned && activePlanList && \(noteItems\.length === 0 \|\| reminderItems\.length === 0\)\) \{\s+return \(\s+<Text[^>]*accessibilityRole="header"/,
    );
  });

  it('counts one of a thing as one, and notes and reminders by their own name', () => {
    expect(read('components/picks/StatChip.tsx')).toContain('const unit = count === 1 ? noun : `${noun}s`;');
    expect(read('components/picks/PicksSummaryRow.tsx').match(/noun="set"/g)).toHaveLength(2);
    const src = read('app/(tabs)/picks.tsx');
    expect(src).toContain("activePlanList === 'notes' ? 'note' : activePlanList === 'reminders' ? 'reminder' : 'pick'");
    expect(src).toContain("${item.count} ${noun}${item.count === 1 ? '' : 's'}");
  });
});
