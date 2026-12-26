import { describe, it, expect } from 'vitest';
import { undoReleaseWarning } from '@festie/shared/utils';
import { read } from './read-source';

const screen = read('app/admin/lineup-import.tsx');
const alerts = read('components/admin/SetTimeAlertsPanel.tsx');

describe('lineup import for organizers (scope manage)', () => {
  it('reads scope and orgId and allows an admin or a manage-scope member', () => {
    expect(screen).toContain("scope: scopeParam, orgId } = useLocalSearchParams");
    expect(screen).toContain("scopeParam === 'manage' ? 'manage' : 'admin'");
    expect(screen).toContain('const allowed = isAdmin || manage;');
    expect(screen).toContain('if (!allowed) {');
  });

  it('shows No access on a 403 or 404 in manage scope', () => {
    expect(screen).toMatch(/manage && err instanceof ApiClientError && \(err\.status === 403 \|\| err\.status === 404\)/);
    expect(screen).toContain('manage && (forbidden ||');
    expect(screen).toContain('MANAGE_EDIT_COPY.noAccessTitle');
  });

  it('passes the scope to every lineupImportApi call', () => {
    for (const call of ['preview', 'commit', 'history', 'undo', 'announcement', 'announce', 'exportCsv']) {
      const calls = screen.match(new RegExp(`lineupImportApi\\.${call}\\([^;]*`, 'g')) ?? [];
      expect(calls.length, call).toBeGreaterThan(0);
      for (const c of calls) expect(c, c).toMatch(/scope\)/);
    }
  });

  it('loads the organization with fetchManageMe and computes canAnnounce like web AdminFestivals', () => {
    expect(screen).toContain('await fetchManageMe()');
    expect(screen).toContain("org.verified && org.role === 'owner' && org.status === 'active'");
  });

  it('skips the announcement fetch and hides the announce action when an organizer cannot announce', () => {
    expect(screen).toContain('manage && !canAnnounce ? Promise.resolve(null)');
    expect(screen).toContain('{canAnnounce ? (');
  });

  it('hides the admin-only days announcement and set-time alerts in manage scope', () => {
    expect(screen).toMatch(/\{manage \? null : \(\s*<>\s*<AnnounceDaysPanel[\s\S]*<SetTimeAlertsPanel[\s\S]*<\/>\s*\)\}/);
  });

  it('uses the organizer wording on the source step and has no name-match lookup', () => {
    expect(screen).toContain('Paste your spreadsheet, or a list of names, one per line');
    expect(screen).not.toContain('matchArtists');
  });

  it('leaves the result step when that import is undone, before it says so', () => {
    expect(screen).toMatch(/if \(result\?\.importId === target\.id\) handleAgain\(\);\s*say\(\s*`Import undone\./);
  });

  it('asks the shared question before a half-done import closes, and holds the iOS swipe', () => {
    expect(screen).toContain('title={LEAVE_COPY.title}');
    expect(screen).toContain('LEAVE_COPY.body({ name: festivalName })');
    expect(screen).toContain('cancelLabel={LEAVE_COPY.stay}');
    expect(screen).toContain('confirmLabel={LEAVE_COPY.discard}');
    expect(screen).toContain('gestureEnabled: !hasWork');
    expect(screen).toContain(
      "const hasWork = step === 'map' || step === 'preview' || (step === 'source' && importText.trim().length > 0);",
    );
    expect(screen).toContain('const leaveGuard = useLeaveGuard(hasWork && allowed && !noAccess);');
    expect(screen).toContain('visible={leaveGuard.asking}');
    expect(screen).toContain('onConfirm={() => leaveGuard.discard(goBack)}');
    expect(screen).toContain('onCancel={leaveGuard.stay}');
    // expo-router never sends beforeRemove, so a guard that listens for it does nothing.
    expect(screen).not.toContain('beforeRemove');
  });

  it('shares CSV files with the mark that makes Excel read UTF-8', () => {
    expect(screen).toContain('file.write(`\\uFEFF${csv}`)');
  });

  it('calls the import step Import, because Approve means a Festie review', () => {
    expect(screen).toContain('title="Import lineup?"');
    expect(screen).not.toContain('Approve');
  });
});

describe('undo release warning (#1094 follow-up)', () => {
  it('feeds the panel releases into the undo confirm', () => {
    expect(alerts).toContain('onLoaded?.(loaded)');
    expect(alerts).toContain('onLoaded?.(null)');
    expect(screen).toContain('onLoaded={setReleases}');
    expect(screen).toContain('undoReleaseWarning(undoTarget?.touchedDates, releases.dates, releases.orphanDates)');
  });

  it('warns when an alert already went out for a touched date', () => {
    const dates = [{ date: '2026-07-10', label: 'Friday', sentAt: '2026-07-01T00:00:00Z' }];
    expect(undoReleaseWarning(['2026-07-10'], dates)).toBe('The Friday alert already went out. Undo will not recall it.');
    expect(undoReleaseWarning(['2026-07-11'], dates)).toBeNull();
  });
});
