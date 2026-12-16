// Source-level guards for the admin screens (no RN renderer in mobile vitest).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const screens = readdirSync(here).filter((f) => f.endsWith('.tsx'));

describe('admin screens', () => {
  it('finds the admin screens', () => {
    expect(screens.length).toBeGreaterThanOrEqual(11);
  });

  it.each(screens)('%s is a default-exported screen gated on isAdmin', (file) => {
    const src = readFileSync(join(here, file), 'utf8');
    expect(src).toMatch(/export default function \w+/);
    expect(src).toContain('useAuthStore((s) => s.isAdmin)');
  });

  it('the root layout blocks non-admins from the admin segment', () => {
    const layout = readFileSync(join(here, '..', '_layout.tsx'), 'utf8');
    expect(layout).toContain('isAdminRouteBlocked(seg, scope, isAdmin, !!user)');
  });

  it('crews names each button per crew and falls back to the user id', () => {
    const src = readFileSync(join(here, 'crews.tsx'), 'utf8');
    expect(src).toContain("accessibilityLabel={`${isExpanded ? 'Hide' : 'View'} ${crew.name}`}");
    expect(src).toContain('accessibilityLabel={`Delete ${crew.name}`}');
    expect(src).toContain('accessibilityLabel={`Remove ${m.username || m.userId} from ${crew.name}`}');
  });
});

describe('admin hub web note', () => {
  const hub = readFileSync(join(here, 'index.tsx'), 'utf8');

  it('points to the web admin for the features mobile does not have', () => {
    expect(hub).toContain('The Spotify picker and artist batch import are on the web admin.');
    expect(hub).toContain("const WEB_ADMIN_URL = 'https://festie.us/admin';");
    expect(hub).toContain('Linking.openURL(WEB_ADMIN_URL)');
  });

  it('names real web admin tabs', () => {
    const webTabs = readFileSync(join(here, '..', '..', '..', 'web', 'src', 'components', 'admin', 'useAdminSearch.ts'), 'utf8');
    for (const tab of ['organizations']) expect(webTabs).toContain(`'${tab}'`);
  });
});

describe('admin artist screens', () => {
  const hub = readFileSync(join(here, 'index.tsx'), 'utf8');

  it('links the three artist screens from the hub, suggestions only with the organizer platform on', () => {
    expect(hub).toContain("route: '/admin/artists'");
    expect(hub).toContain("route: '/admin/artist-review'");
    expect(hub).toMatch(/organizerPlatform \? \[\{ label: 'Artist suggestions'.*route: '\/admin\/artist-suggestions'/);
  });

  it('suggestions and the Artists links respect organizerPlatform like the web tab', () => {
    for (const file of ['artists.tsx', 'artist-suggestions.tsx']) {
      expect(readFileSync(join(here, file), 'utf8')).toContain('s.user?.organizerPlatform !== false');
    }
  });

  it.each(['artist-review.tsx', 'artist-suggestions.tsx'])('%s confirms before it decides', (file) => {
    const src = readFileSync(join(here, file), 'utf8');
    expect(src).toContain('<ConfirmDialog');
    expect(src).not.toMatch(/onPress=\{\(\) => void (decide|run)\(/);
  });

  it('Artists clears the open merge panel on collapse, scope change and search', () => {
    const src = readFileSync(join(here, 'artists.tsx'), 'utf8');
    expect(src).toContain('if (open) setMergeId(null);');
    expect(src).toContain("setScope('all'); setMergeId(null);");
    expect(src).toContain("setScope('duplicates'); setMergeId(null);");
    expect(src).toContain('setQuery(text); setMergeId(null);');
  });

  it('the merge panel confirms, then re-authenticates', () => {
    const src = readFileSync(join(here, '..', '..', 'components', 'admin', 'ArtistMergePanel.tsx'), 'utf8');
    expect(src).toContain('<ConfirmDialog');
    expect(src).toContain('withReauth(');
  });
});

describe('organizations and publish requests', () => {
  const read = (f: string) => readFileSync(join(here, f), 'utf8');

  it('the hub links both screens and hides them when the organizer platform is off', () => {
    const hub = read('index.tsx');
    expect(hub).toContain("route: '/admin/organizations'");
    expect(hub).toContain("route: '/admin/publish-requests'");
    expect(hub).toContain('organizerPlatform === false');
  });

  it.each(['organizations.tsx', 'organization-detail.tsx', 'publish-requests.tsx'])('%s respects the organizer platform flag', (file) => {
    expect(read(file)).toMatch(/organizerPlatform [!=]== false/);
  });

  it('suspend needs a reason and a confirm step', () => {
    const src = read('organization-detail.tsx');
    expect(src).toContain('disabled={reasonMissing || busy}');
    expect(src).toContain("setOrganizationStatus(id, status, confirm === 'suspend' ? reason.trim() : undefined)");
  });

  it('approve and decline are confirmed, and decline needs a note', () => {
    const src = read('publish-requests.tsx');
    expect(src).toContain("setConfirm({ kind: 'approve', request: r })");
    expect(src).toContain("setConfirm({ kind: 'decline', request: r })");
    expect(src).toContain('note.trim().length === 0');
  });
});

describe('admin reports screen', () => {
  const src = readFileSync(join(here, 'reports.tsx'), 'utf8');
  const hub = readFileSync(join(here, 'index.tsx'), 'utf8');

  it('confirms before it resolves a report and names each button per report', () => {
    expect(src).toContain('<ConfirmDialog');
    expect(src).toContain('setPending({ report, status:');
    expect(src).toContain('accessibilityLabel={`Mark report about ${subjectOf(report)} as actioned`}');
    expect(src).toContain('accessibilityLabel={`Dismiss report about ${subjectOf(report)}`}');
  });

  it('opens a set report through buildSetUrl', () => {
    expect(src).toContain('Linking.openURL(buildSetUrl(report.setId!))');
  });

  it('is linked from the hub with an open count', () => {
    expect(hub).toContain("route: '/admin/reports'");
    expect(hub).toContain("fetchAdminReports('open')");
  });
});

describe('admin audit, organizations and analytics parity', () => {
  const read = (f: string) => readFileSync(join(here, f), 'utf8');

  it('audit marks failed rows in the hint line and the accessibility label', () => {
    const src = read('audit.tsx');
    expect(src).toContain("entry.status !== 'success' ? <Text style={[styles.rowHint, styles.failedText]}>Failed</Text> : null");
    expect(src).toContain("entry.status !== 'success' ? ' (failed)' : ''");
  });

  it('audit keeps only the scope tabs fixed; the filters scroll with the list', () => {
    const src = read('audit.tsx');
    expect(src.indexOf('styles.searchBox')).toBeGreaterThan(src.indexOf('<ScrollView'));
    expect(src).toContain('keyboardShouldPersistTaps="handled"');
  });

  it('organizations can create one and filter to those with no owner', () => {
    const src = read('organizations.tsx');
    expect(src).toContain('createOrganization(');
    expect(src).toContain('o.ownerCount === 0');
    expect(src).toContain('pendingCount');
  });

  it('analytics shows the growth card from the shared summary', () => {
    const src = read('analytics.tsx');
    expect(src).toContain('fetchAdminGrowth()');
    expect(src).toContain('summarizeGrowth(report)');
  });
});
