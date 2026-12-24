import { describe, it, expect } from 'vitest';
import { read } from './read-source';


describe('crew tab states', () => {
  it('uses useActiveCrew and the error copy', () => {
    const src = read('app/(tabs)/crew.tsx');
    expect(src).toContain('useActiveCrew(');
    expect(src).toContain("Couldn't load your crew");
    expect(src).not.toContain('selectCrew(crews[0]!.id)');
  });
  it('shows the offline-join state instead of the load error', () => {
    expect(read('app/(tabs)/crew.tsx')).toContain("Joining when you're back online");
  });
  it('keeps the load error apart from mutation errors', () => {
    const card = read('components/crew/CrewStatusBody.tsx');
    expect(read('components/crew/CrewLoadErrorState.tsx')).toContain('<CrewStatusBody status="error" error={error}');
    expect(card).not.toContain('s.loadError');
    expect(card).toContain("error ?? 'Check your connection");
    expect(card).toContain("offlineMode ? 'offline' : 'loadError'");
    expect(read('app/(tabs)/crew.tsx')).toContain('error !== loadError');
  });
  it('does not show a failed background read as a failed action on an archived festival', () => {
    const src = read('app/(tabs)/crew.tsx');
    // A crew of another festival stays editable, so its action errors must still show.
    expect(src).toContain('const actionError = error && error !== loadError && !(readOnly && crewFestival) ? error : null;');
    // The hidden error must not hide the stale row as well.
    expect(src.match(/\(stale && !actionError\)/g)).toHaveLength(2);
  });
  it('announces a queued home base save', () => {
    const src = read('components/CrewHomeBase.tsx');
    expect(src).toContain("outcome === 'queued'");
    expect(src).toContain('announceForAccessibility(QUEUED_WRITE_MESSAGE)');
  });
  it('blocks the settle button while the write is in flight', () => {
    const src = read('components/CrewExpenses.tsx');
    expect(src).toContain('setSettling(true)');
    expect(src).toContain('settlingRef.current = true');
    expect(src).toContain('settlingRef.current = false');
    expect(src).toContain('setSettling(false)');
    // Also off while an earlier payment to that person is not sent yet.
    expect(src).toContain('disabled={settling || waiting}');
    expect(src).toContain('accessibilityState={{ disabled: settling || waiting, busy: settling }}');
  });
  it('crewFestival re-exports the shared helper', () => {
    expect(read('lib/crewFestival.ts')).toContain("from '@festie/shared/utils'");
  });
});

describe('crew stale-data note (design r6 R6gaps-69)', () => {
  it('shows one polite Retry row for stale data', () => {
    const src = read('app/(tabs)/crew.tsx');
    expect(src).toContain("import StaleRow from '../../components/StaleRow';");
    expect(src).toMatch(/<StaleRow\s+show\s/);
    expect(src).toContain('style={styles.staleRow}');
    const row = read('components/StaleRow.tsx');
    expect(row).toContain('STATUS_ROW_COPY.staleRefresh');
    expect(row).toContain('style={[s.row, style]}');
    expect(row).toContain('label={RETRY_LABEL}');
    expect(row).toContain('accessibilityLiveRegion="polite"');
    expect(src).not.toContain('Showing saved data. $');
  });
  it('keeps the stale row out of the pinned chrome and in each tab body', () => {
    const src = read('app/(tabs)/crew.tsx');
    const chrome = src.slice(src.indexOf('style={[styles.crewChrome'), src.indexOf('<CrewMembersTab'));
    expect(chrome).not.toContain('<StaleRow');
    expect(chrome).not.toContain('{staleNote}');
    expect(chrome).toContain('accessibilityLiveRegion="assertive"');
    for (const tab of ['CrewMembersTab', 'CrewPlanTab', 'CrewFindTab', 'CrewMoneyTab']) {
      expect(src).toMatch(new RegExp(`<${tab}[^>]*staleNote=\\{staleNote\\}`));
      expect(read(`components/crew/${tab}.tsx`)).toContain('{staleNote}');
    }
  });
});
