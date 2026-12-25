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
    expect(src.match(/panHandlers/g)).toHaveLength(1);
    expect(src).toMatch(/const settle = useEffectEvent\([\s\S]*?if \(visible && !closes\) return enter\(\{ velocity \}\);\s*leave\(velocity\);\s*if \(visible\) onClose\(\);/);
    expect(src).toContain('onPanResponderTerminate: () => setRelease({ closes: false, velocity: 0 })');
    expect(src).toContain('y.set(sheetDragOffset(start + g.dy))');
  });
  it('stops a moving sheet where the finger catches it', () => {
    // The first move comes in a later touch event, so a spring left running would put `start` out of date.
    expect(src).toMatch(/onPanResponderGrant: \(\) => \{\s*start = y\.get\(\);[^}]*y\.set\(start\);\s*\}/);
  });
  it('keeps the speed of the release and returns when the parent refuses the close', () => {
    // vy is points per millisecond; a spring takes points per second.
    expect(src).toContain('setRelease({ closes: releaseClosesSheet(g.dy, g.vy), velocity: g.vy * 1000 })');
    expect(src).toContain('withSpring(closed, { ...spring.touch, velocity, overshootClamping: true }, done)');
    expect(src).toContain('requestAnimationFrame(() => returnIfRefused())');
    expect(src).toContain('if (visible && leaving.current) enter();');
  });
  it('keeps the window up and filled until the sheet has left', () => {
    expect(src).toContain('const open = visible || mounted;');
    expect(src).toContain('if (visible && !mounted) setMounted(true);');
    expect(src).toContain('<HeldContent held={!visible}>{children}</HeldContent>');
    // A cancelled animation reports no end, and a window left up would block the whole app.
    expect(src).toMatch(/setTimeout\(\(\) => exited\(\), durationSpatial\.med\)/);
  });
  it('moves the scrim with the sheet, and fades in place under Reduce Motion', () => {
    expect(src).toContain('1 - y.get() / height.get()');
    expect(src).toContain('y.set(reduceMotion ? 0 : withSpring(0');
    expect(src).toContain('const fade = { duration: durationEffects.fast, reduceMotion: ReduceMotion.Never };');
    expect(src).toContain('if (reduceMotion) shown.set(withTiming(0, fade, done));');
  });
  it('glides with the Android keyboard, and so does DialogShell under a scrim that never moves', () => {
    const glide = 'layout={reduceMotion ? undefined : keyboardGlide}';
    const dialog = readFileSync(join(__dirname, 'DialogShell.tsx'), 'utf8');
    expect(src).toContain(glide);
    expect(dialog).toContain(glide);
    expect(dialog).toMatch(/<View style=\{styles\.scrim\}>\s*\{keyboardAvoiding \? <KeyboardAvoidingRoot/);
  });
  it('paints the ground below the sheet behind the content, so it cannot cover the last button', () => {
    expect(src).toMatch(/panelStyle\]\}>\s*(\{\/\*[^\n]*\*\/\}\s*)?<View style=\{styles\.apron\} \/>\s*<View style=\{styles\.band\}/);
  });
  it('stays a centred, readable width on a tablet', () => {
    expect(src).toContain("style={{ maxHeight, width: '100%', maxWidth: 520, alignSelf: 'center' }}");
  });
  it('drops the bottom inset while the iOS keyboard covers it, and keeps it on Android', () => {
    expect(src).toContain("if (!keyboardAvoiding || Platform.OS !== 'ios') return;");
    expect(src).toContain("Keyboard.addListener('keyboardWillShow', () => setIosKeyboardUp(true))");
    expect(src).toContain("Keyboard.addListener('keyboardWillHide', () => setIosKeyboardUp(false))");
    expect(src).toMatch(/\{ paddingBottom: t\.spacing\[5\] \+ insets\.bottom \},\s*iosKeyboardUp && \{ paddingBottom: t\.spacing\[5\] \},/);
  });
  it('keeps the title and the last row while it slides out, and the last row out of the body', () => {
    expect(src).toMatch(/<HeldContent held=\{!visible\}>\{children\}<\/HeldContent>\s*\{footer \? \(/);
    expect(src).toContain('<HeldContent held={!visible}>{footer}</HeldContent>');
    expect(src).toMatch(/footer: \{\s*marginTop: 'auto',/);
  });
  it('mounts a host for questions inside its window', () => {
    expect(src).toContain('{visible ? <AskHost /> : null}');
  });
  it('caps the bottom inset at the window inset', () => {
    expect(src).toContain('sheetBottomInset(useSafeAreaInsets().bottom, initialWindowMetrics?.insets.bottom)');
  });
});
