import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Source-level guard: mobile tests run in plain node with no RN render harness.
const src = readFileSync(join(__dirname, 'SheetShell.tsx'), 'utf8');

describe('SheetShell', () => {
  it('gives the X a pressed state, the close label and the button role', () => {
    expect(src).toMatch(/<AppPressable\s+style=\{styles\.close\}\s+onPress=\{onClose\}[\s\S]*?accessibilityRole="button"[\s\S]*?accessibilityLabel=\{backdropLabel\}[\s\S]*?name="close"/);
    expect(src.match(/accessibilityLabel=/g)).toHaveLength(1);
  });
  it('keeps the grabber tap and hides the grabber from screen readers on both platforms', () => {
    const grabber = src.match(/<AppPressable\s+style=\{styles\.grabberHit\}[\s\S]*?<\/AppPressable>/)?.[0];
    expect(grabber).toContain('onPress={onClose}');
    expect(grabber).toContain('accessibilityElementsHidden');
    expect(grabber).toContain('importantForAccessibility="no-hide-descendants"');
  });
  it('keeps the scrim bare and hidden from screen readers', () => {
    expect(src).toContain('<Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />');
  });
  it('drags from the top band only and calls the newest onClose', () => {
    expect(src).toContain('<View style={styles.band} {...pan.panHandlers}>');
    expect(src).toContain('const requestClose = useEffectEvent(onClose);');
    expect(src).toContain('if (release.closes) requestClose();');
    expect(src).toContain('onPanResponderTerminate: () => setRelease({ closes: false })');
    expect(src).toContain('requestAnimationFrame(() => returnToTop())');
    expect(src).toContain('offset.set(reduceMotion ? 0 : withTiming(0');
    expect(src).toContain('Math.max(0, g.dy)');
  });
  it('stays a centred, readable width on a tablet', () => {
    expect(src).toContain("style={{ maxHeight, width: '100%', maxWidth: 520, alignSelf: 'center' }}");
  });
  it('caps the bottom inset at the window inset', () => {
    expect(src).toContain('sheetBottomInset(useSafeAreaInsets().bottom, initialWindowMetrics?.insets.bottom)');
  });
});
