import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const read = (f: string) => readFileSync(join(__dirname, '..', 'app', 'admin', f), 'utf8');

// The result banner must stay on screen and be announced, not scroll away inside the list.
describe.each(['crews.tsx', 'reports.tsx', 'organization-detail.tsx'])('admin %s banner', (file) => {
  const src = read(file);
  it('announces the banner', () => {
    expect(src).toContain('<NoticeBanner notice={banner}');
    const banner = readFileSync(join(__dirname, '..', 'components', 'admin', 'NoticeBanner.tsx'), 'utf8');
    expect(banner).toContain('accessibilityLiveRegion="polite"');
    expect(banner).toContain("accessibilityRole={error ? 'alert' : undefined}");
  });
  it('keeps the banner outside the scrolling list', () => expect(src).not.toMatch(/ListHeaderComponent=\{\s*<View style=\{styles\.headerBlock\}>\s*\{banner/));
});

describe('admin crews', () => {
  const src = read('crews.tsx');
  it('supports pull-to-refresh', () => expect(src).toContain('<RefreshControl'));
  it('shares the invite code', () => expect(src).toContain('Share.share({ message: code })'));
  it('shows a retry when members fail to load', () => {
    expect(src).toContain('membersFailed');
    expect(src).toContain("Couldn't load members.");
  });
});

describe('admin organization detail', () => {
  const src = read('organization-detail.tsx');
  it('toggles verification', () => expect(src).toContain('setOrganizationVerified(id, next)'));
  it('removes members behind reauth', () => {
    expect(src).toMatch(/withReauth\(\s*async \(\) => \{\s*if \(userId\) await removeOrganizationMember/);
    expect(src).toContain('{reauthDialog}');
  });
});
