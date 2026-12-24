import { describe, it, expect } from 'vitest';
import { read } from './read-source';

// Source-level guards for design sweep round 6, mobile admin core (no RN renderer in mobile vitest).

const SCREENS = ['audit', 'analytics', 'organizations', 'reports', 'user-detail', 'organization-detail'].map((n) => `app/admin/${n}.tsx`);
const SHARED = ['NoticeBanner', 'ConfirmDialog', 'UserPicker'].map((n) => `components/admin/${n}.tsx`);

describe('admin core r6', () => {
  it.each([...SCREENS, ...SHARED])('%s uses a pressable with the Android ripple', (file) => {
    const src = read(file);
    expect(src).not.toContain('TouchableOpacity');
    expect(src).toMatch(/<(AppPressable|FilterChip)\b/);
  });
  it('the shared chip has the Android ripple too', () => {
    expect(read('components/admin/FilterChip.tsx')).toContain('<PressableScale');
    expect(read('components/PressableScale.tsx')).toContain('android_ripple=');
  });
  it('the icon-only hits use a borderless ripple', () => {
    expect(read('components/admin/NoticeBanner.tsx')).toContain('borderless');
    expect(read('app/admin/analytics.tsx')).toContain('borderless');
  });
  it.each(['index', 'audit', 'analytics'])('%s retry shows the spinner and does not use the pull-to-refresh handler', (name) => {
    const src = read(`app/admin/${name}.tsx`);
    expect(src).toContain('const onRetry = useCallback(');
    expect(src).toMatch(/onRetry = useCallback\(\(\) => \{\s*setLoading\(true\);/);
    expect(src).toContain("onPress: onRetry");
  });
  it('reports filter chips wrap and a filter change shows loading in the same batch', () => {
    const src = read('app/admin/reports.tsx');
    expect(src).toMatch(/filters: \{\s*flexDirection: 'row',\s*flexWrap: 'wrap',/);
    expect(src).toMatch(/setBanner\(null\);\s*\/\/[^\n]*\n\s*setLoading\(true\);/);
  });
  it('users shows results as a NoticeBanner and no false empty state while searching', () => {
    const src = read('app/admin/users.tsx');
    expect(src).toContain('<NoticeBanner notice={notice} onDismiss={dismissNotice} />');
    expect(src).toContain('error: true });');
    expect(src).toContain('users.length === 0 && loading ? null');
  });
  it('organization detail retries a failed festival list', () => {
    const src = read('app/admin/organization-detail.tsx');
    expect(src).toContain('festivalsFailed');
    expect(src).toContain('onPress={loadFestivals}');
  });
  it('organizations has a name search and radio kind chips', () => {
    const src = read('app/admin/organizations.tsx');
    expect(src).toContain('Search organizations');
    expect(src).toContain('accessibilityRole="radio"');
    expect(src).toContain('accessibilityState={{ checked: kind === k.value }}');
    expect(src).toContain('<FilterChip');
    expect(read('components/admin/FilterChip.tsx')).toMatch(/chipActive: \{[^}]*backgroundColor: t\.colors\.ring\.aqua/);
  });
  it('audit hides raw JSON, wraps the scope row and scrolls to the entries heading', () => {
    const src = read('app/admin/audit.tsx');
    expect(src).toContain("'Raw details'");
    expect(src).toMatch(/scopeRow: \{\s*flexDirection: 'row',\s*flexWrap: 'wrap'/);
    expect(src).toContain('scrollTo({ y: entriesY.current');
    expect(src).toContain('`Page ${pageNumber}. Showing');
  });
  it('analytics keeps the growth section mounted across a festival switch', () => {
    const src = read('app/admin/analytics.tsx');
    expect(src).toContain('loading && !loadedOnce');
    expect(src).toMatch(/\) : \(\s*<LoadingState label="Loading analytics" compact \/>\s*\)\}/);
  });
  it('home exposes the archived toggle state, a restoring label and finds organizations', () => {
    const src = read('app/admin/index.tsx');
    expect(src).toContain('accessibilityState={{ expanded: showArchived }}');
    expect(src).toContain("restoringId === f.id ? 'Restoring…' : 'Restore'");
    expect(src).toContain('organizations: orgs');
  });
});
