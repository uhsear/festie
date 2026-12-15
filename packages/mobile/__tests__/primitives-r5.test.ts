import { describe, it, expect } from 'vitest';
import { AVATAR_SIZE_PX } from '@festie/shared/constants';
import { read } from './read-source';

describe('design sweep r5 mobile primitives', () => {
  it('Avatar caps initials scale and has an lg size the identity card uses', () => {
    expect(read('components/Avatar.tsx')).toContain('maxFontSizeMultiplier={1}');
    expect(read('components/Avatar.tsx')).toContain('AVATAR_SIZE_PX');
    expect(AVATAR_SIZE_PX.lg).toBe(56);
    expect(read('components/AccountIdentityCard.tsx')).toContain('<Avatar');
    expect(read('components/AccountIdentityCard.tsx')).toMatch(/avatarTap: \{\s*width: AVATAR_SIZE_PX\.lg,\s*height: AVATAR_SIZE_PX\.lg,/);
  });
  it('EmptyState announces once per platform: iOS announce, Android live region on the title', () => {
    const src = read('components/EmptyState.tsx');
    expect(src).toContain("announces && Platform.OS === 'ios'");
    expect(src).toContain('<Content {...contentProps}>');
    expect(src).toMatch(/accessibilityRole="header" accessibilityLiveRegion=/);
  });
  it('DangerOutlineButton spaces the label from the spinner', () => {
    expect(read('components/Button.tsx')).toContain('loading && styles.loadingLabel');
  });
});
