// Source-level guards for the round 6 mobile accessibility fixes.
import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('design r6 mobile a11y shells', () => {
  it('announces a social sign-in load failure on iOS', () => {
    expect(read('components/ProviderButtons.tsx')).toContain('useAnnounceIos(loadFailed ? PROVIDER_COPY.loadFailed : null)');
  });

  it('closes both modal shells with the VoiceOver escape gesture', () => {
    expect(read('components/SheetShell.tsx')).toContain('onAccessibilityEscape={onClose}');
    expect(read('components/DialogShell.tsx')).toContain('onAccessibilityEscape={onClose}');
  });

  it('caps GhostRow text, hides pills at large text and limits the width', () => {
    const src = read('components/GhostRow.tsx');
    expect(src.match(/maxFontSizeMultiplier=\{MAX_FONT_SCALE\}/g)?.length).toBe(3);
    expect(src).toContain('largeText');
    expect(src).toContain('maxWidth: 320');
  });

  it('uses AppPressable in the guest legal footer and no unlabelled wrapper label', () => {
    const src = read('components/GuestLegalFooter.tsx');
    expect(src).toContain('<AppPressable');
    expect(src).not.toContain('TouchableOpacity');
    expect(src).not.toContain('ariaLabel');
  });

  it('caps the join screen title and error text', () => {
    const src = read('app/join/[code].tsx');
    expect(src).toContain('accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}');
    expect(src).toContain('<LiveText style={styles.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>');
    expect(src).toContain('accessibilityLiveRegion="assertive" maxFontSizeMultiplier={MAX_FONT_SCALE}');
  });
});
