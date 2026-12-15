import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('design sweep r5 mobile primitives', () => {
  it('Avatar caps initials scale and has an lg size the identity card uses', () => {
    expect(read('components/Avatar.tsx')).toContain('maxFontSizeMultiplier={1}');
    expect(read('components/Avatar.tsx')).toContain('lg: 64');
    expect(read('components/AccountIdentityCard.tsx')).toContain('<Avatar');
  });
  it('EmptyState announces once per platform: iOS announce, Android live region on the title', () => {
    const src = read('components/EmptyState.tsx');
    expect(src).toContain("announces && Platform.OS === 'ios'");
    expect(src).toContain('<Content {...contentProps}>');
    expect(src).toMatch(/accessibilityRole="header" accessibilityLiveRegion=/);
  });
  it('DangerOutlineButton spaces the label from the spinner', () => {
    expect(read('components/DangerOutlineButton.tsx')).toContain('labelLoading');
  });
});
