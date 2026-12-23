import { read } from './read-source';

// automaticallyAdjustKeyboardInsets is iOS-only; the edge-to-edge Android window does not resize,
// so the More screen and its settings pages need a KeyboardAvoidingView or lower fields stay under the keyboard.
describe('account screen Android keyboard avoidance', () => {
  it.each(['app/(tabs)/account.tsx', 'app/settings/[section].tsx'])('%s is a KeyboardAvoidingView with height behavior on Android', (file) => {
    const src = read(file);
    expect(src).toContain('<KeyboardAvoidingView');
    expect(src).toContain("behavior={Platform.OS === 'android' ? 'height' : undefined}");
    expect(src).toContain('</KeyboardAvoidingView>');
  });

  it('a settings page counts its native header, which sits above the view', () => {
    expect(read('app/settings/[section].tsx')).toContain('keyboardVerticalOffset={headerHeight}');
  });
});
