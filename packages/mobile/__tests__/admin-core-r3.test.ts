import { describe, it, expect } from 'vitest';
import { read } from './read-source';

// Source-level guards for design sweep round 3, mobile admin core screens (no RN renderer in mobile vitest).

const admin = (name: string) => read(`app/admin/${name}.tsx`);

describe('admin home', () => {
  const src = admin('index');
  it('renders festival rows as a plain View outside Select mode so the action buttons stay reachable', () => {
    expect(src).toContain('<View key={f.id} style={rowStyle}>');
    expect(src).not.toContain('disabled={!selectMode}');
  });
  it('keeps the loaded screen when a refresh fails', () => {
    expect(src).toContain('error && !hasData');
    expect(src).toContain('announceForAccessibility(REFRESH_FAILED)');
  });
  it('shows waiting counts and puts Admin actions above the festival list', () => {
    expect(src).toContain('fetchReviewQueue');
    expect(src).toContain("fetchArtistReview('pending', 1, 0)");
    expect(src.indexOf('<SectionLabel>Admin actions</SectionLabel>')).toBeLessThan(src.indexOf('<SectionLabel>Festivals</SectionLabel>'));
  });
  it('leaves Select mode on Android back', () => {
    expect(src).toContain("BackHandler.addEventListener('hardwareBackPress'");
  });
});

describe('admin list screens', () => {
  it.each(['crews', 'reports'])('%s keeps loaded rows when a refresh fails and speaks the banner', (name) => {
    const src = admin(name);
    expect(src).toMatch(/error && (crews|items)\.length === 0/);
    expect(src).toContain('useNoticeScroll');
  });
  it('users speaks notices, shows a searching status and leaves Select mode on back', () => {
    const src = admin('users');
    expect(src).toContain('useNoticeScroll<ScrollViewInstance>(notice)');
    expect(src).toContain('Searching…');
    expect(src).toContain("BackHandler.addEventListener('hardwareBackPress'");
    expect(src).not.toMatch(/styles\.rowHint\} numberOfLines=\{1\}>\s*\{revealedId/);
  });
  it('user detail does not clip the revealed email', () => {
    expect(admin('user-detail')).not.toMatch(/numberOfLines=\{1\}>\s*\{showEmail/);
  });
  it('audit labels rows with the target, uses no blocking Alert and scrolls to top on paging', () => {
    const src = admin('audit');
    expect(src).toContain("entry.targetLabel ? `, ${entry.targetLabel}` : ''");
    expect(src).not.toContain('Alert.alert');
    expect(src).toContain('scrollToEntries();');
  });
  it('analytics keeps data on a failed refresh and scrolls the selected pill into view', () => {
    const src = admin('analytics');
    expect(src).not.toContain('setData(null);\n    }');
    expect(src).toContain('pillScrollRef.current?.scrollTo');
    expect(src).not.toContain('numberOfLines={1}>\n                        {s.mustCount');
  });
});

describe('admin organizations', () => {
  it('lists link to Publish requests with the queue counts and name the status in the row label', () => {
    const src = admin('organizations');
    expect(src).toContain("router.push('/admin/publish-requests')");
    expect(src).toContain('fetchReviewQueue');
    expect(src).toContain('accessibilityLabel={`Open ${o.name}, ${orgSubLine(o)}`}');
  });
  it('detail renames, adds members, hands back and moves festivals through the shared services', () => {
    const src = admin('organization-detail');
    for (const fn of ['updateManageOrganization', 'addOrganizationMember', 'handBackFestival', 'transferFestival']) {
      expect(src).toContain(fn);
    }
    expect(src).toContain('automaticallyAdjustKeyboardInsets');
    expect(src).toContain('<RefreshControl');
    expect(src).toContain('REFRESH_FAILED');
  });
});

describe('admin screens clear the native header', () => {
  it.each(['index', 'crews', 'reports', 'organizations', 'organization-detail'])('%s scroll style has top padding', (name) => {
    expect(admin(name)).toMatch(/scroll: \{[^}]*paddingTop: t\.spacing\[4\]/s);
  });
});
