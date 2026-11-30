import { read } from './read-source';

// automaticallyAdjustKeyboardInsets is iOS-only; the edge-to-edge Android window does not resize,
// so the More screen needs a KeyboardAvoidingView or lower fields stay under the keyboard.
describe('account screen Android keyboard avoidance', () => {
  it('wraps the screen in a KeyboardAvoidingView with height behavior on Android', () => {
    const src = read('app/(tabs)/account.tsx');
    expect(src).toMatch(/<KeyboardAvoidingView[^>]*behavior=\{Platform\.OS === 'android' \? 'height' : undefined\}[^>]*testID="account-screen"/);
    expect(src).toContain('</KeyboardAvoidingView>');
  });
});
