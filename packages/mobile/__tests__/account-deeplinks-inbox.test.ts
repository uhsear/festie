// Source-level guards for the account refresh, identity label, public-schedule loading and inbox live regions.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { read } from './read-source';

const root = join(__dirname, '..');

describe('design sweep: account deep links and inbox', () => {
  it('pull-to-refresh bumps Devices, Privacy and Public schedule', () => {
    const src = read('app/settings/[section].tsx');
    for (const name of ['AccountDevicesSection', 'AccountPrivacySection', 'AccountPublicScheduleSection']) {
      expect(src).toContain(`<${name} refreshSignal={historyReload} />`);
      expect(read(`components/${name}.tsx`)).toMatch(/refreshSignal = 0/);
    }
  });

  it('the Email row label carries the full email, which the row itself can shorten', () => {
    expect(read('components/AccountEmailSection.tsx')).toContain('accessibilityLabel={`${ACCOUNT_COPY.emailLabel}: ${current ?? ACCOUNT_COPY.emailNotSet}.');
  });

  it('public schedule Open and Share show a loading state', () => {
    expect(read('components/AccountPublicScheduleSection.tsx').match(/loading=\{statusLoading\}/g)).toHaveLength(2);
  });

  it('inbox error uses one live region on the text, with no role=alert beside it', () => {
    const src = read('app/inbox.tsx');
    expect(src).toMatch(/<Text style=\{styles\.errorText\} accessibilityLiveRegion="polite">/);
    expect(src).not.toContain('accessibilityRole="alert"');
  });

  // Android ignores a live region on a View that is not accessible. Existing hits belong to other screens.
  it('no new live region sits on a View that is not accessible', () => {
    const allowed = [
      'app/(auth)/forgot-password.tsx', 'app/(tabs)/crew.tsx', 'app/(tabs)/picks.tsx', 'app/admin/lineup-import.tsx',
      'app/admin/publish-requests.tsx', 'app/set/[setId].tsx', 'components/AccountNotificationPrefsSection.tsx',
      'components/AccountNotificationsSection.tsx', 'components/CaughtNowCard.tsx', 'components/ClashCards.tsx',
      'components/InviteCard.tsx', 'components/NowSurface.tsx', 'components/OfflineBanner.tsx', 'components/OfflineMap.tsx',
      'components/SetCardMobile.tsx', 'components/SetRatingSummary.tsx', 'components/Toaster.tsx', 'components/set-detail/NoteStatus.tsx',
    ];
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
        const rel = `${dir}/${e.name}`;
        if (e.isDirectory()) walk(rel);
        else if (rel.endsWith('.tsx') && /<View\b[^>]*?accessibilityLiveRegion[^>]*?>/s.test(read(rel)) && [...read(rel).matchAll(/<View\b[^>]*?>/gs)].some((m) => m[0].includes('accessibilityLiveRegion') && !/\baccessible\b/.test(m[0]))) hits.push(rel);
      }
    };
    walk('app');
    walk('components');
    expect(hits.filter((h) => !allowed.includes(h))).toEqual([]);
  });
});
