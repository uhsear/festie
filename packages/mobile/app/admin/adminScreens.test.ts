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
    expect(layout).toContain("seg[0] === 'admin' && !!user && !isAdmin");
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
    expect(hub).toContain('The artist repository and the artist review queue are on the web admin.');
    expect(hub).toContain("const WEB_ADMIN_URL = 'https://festie.us/admin';");
    expect(hub).toContain('Linking.openURL(WEB_ADMIN_URL)');
  });

  it('names real web admin tabs', () => {
    const webTabs = readFileSync(join(here, '..', '..', '..', 'web', 'src', 'components', 'admin', 'useAdminSearch.ts'), 'utf8');
    for (const tab of ['organizations', 'artists', 'review']) expect(webTabs).toContain(`'${tab}'`);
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
    expect(src).toContain('accessibilityLabel={`Resolve report about ${subjectOf(report)} as actioned`}');
    expect(src).toContain('accessibilityLabel={`Resolve report about ${subjectOf(report)} as dismissed`}');
  });

  it('opens a set report through buildSetUrl', () => {
    expect(src).toContain('Linking.openURL(buildSetUrl(report.setId!))');
  });

  it('is linked from the hub with an open count', () => {
    expect(hub).toContain("route: '/admin/reports'");
    expect(hub).toContain("fetchAdminReports('open')");
  });
});
