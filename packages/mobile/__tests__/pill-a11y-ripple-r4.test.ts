import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(join(__dirname, '..', 'components', f), 'utf8');

describe('design sweep r4: pill a11y and ripple', () => {
  it('every role="text" View with a label is accessible (iOS ignores the label otherwise)', () => {
    for (const f of ['LiveBadge', 'FreshnessChip', 'OfflineStatusChip', 'PasswordStrengthMeter', 'LowPowerControls']) {
      const src = read(`${f}.tsx`);
      const sites = src.match(/accessibilityRole="text"/g) ?? [];
      const ok = src.match(/accessible accessibilityRole="text"/g) ?? [];
      expect(sites.length, f).toBeGreaterThan(0);
      expect(ok.length, f).toBe(sites.length);
    }
    // The Admin badge stands inside a button, where iOS reads only the button's label, so that label says it.
    const identity = read('AccountIdentityCard.tsx');
    expect(identity).not.toContain('accessibilityRole="text"');
    expect(identity).toContain("${isAdmin ? ', Administrator' : ''}`}");
  });

  it('LiveBadge is a StatusWord at the 14px label size', () => {
    expect(read('LiveBadge.tsx')).toContain('<StatusWord ');
    expect(read('StatusWord.tsx')).toContain("typeStyle('label', 600, ");
  });

  it('FollowButton is an AppPressable switch with checked state', () => {
    const src = read('FollowButton.tsx');
    expect(src).not.toContain('TouchableOpacity');
    expect(src).toContain('accessibilityRole="switch"');
    expect(src).toContain('checked: following');
    expect(src).toContain('busy: pending');
    expect(src).not.toContain('unfollowA11y');
    expect(src).not.toContain('numberOfLines');
  });

  it('shared chips use AppPressable, not TouchableOpacity', () => {
    for (const f of ['ScheduleDayChips', 'CrewTabBar', 'ArtistSheetHost']) {
      const src = read(`${f}.tsx`);
      expect(src, f).not.toContain('TouchableOpacity');
      expect(src, f).toContain("from './AppPressable'");
    }
  });
});
