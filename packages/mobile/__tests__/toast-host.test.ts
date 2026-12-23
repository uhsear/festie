import { describe, it, expect } from 'vitest';
import { read } from './read-source';


// The toast host is components/Toaster.tsx. A second host would render every toast twice.
describe('t3 toast host source guards', () => {
  it('root layout mounts the Toaster once, after loading', () => {
    const src = read('app/_layout.tsx');
    expect(src.match(/<Toaster\s*\/>/g)).toHaveLength(1);
    expect(src).toContain('{!loading && <Toaster />}');
  });

  it('Toaster reads the shared toasts and dismisses them', () => {
    const src = read('components/Toaster.tsx');
    expect(src).toContain('s.toasts');
    expect(src).toContain('dismissToast');
  });

  // The store caps the list. A second cap here would hide an Undo whose delete is still pending.
  it('Toaster renders every toast the store keeps', () => {
    expect(read('components/Toaster.tsx')).not.toContain('.slice(');
  });

  it('Undo button names its message and plain toasts get screen-reader time', () => {
    const src = read('components/Toaster.tsx');
    expect(src).toContain('accessibilityLabel={`Undo: ${toast.message}`}');
    expect(src).toContain('isScreenReaderEnabled');
    expect(src).toContain('getRecommendedTimeoutMillis');
  });

  it('Toaster uses coral for errors, dismisses on tap and offsets with useListBottomInset', () => {
    const src = read('components/Toaster.tsx');
    expect(src).toContain('error: t.colors.accent.coral');
    expect(src).not.toContain('coralStrong');
    expect(src).toContain('onPress={() => dismissToast(toast.id)}');
    expect(src).toContain('useListBottomInset(');
  });

  // Tapping SOS shows "Hold to send SOS": over the button, the toast would block the hold it asks for.
  it('Toaster sits above the SOS button on every screen that has one', () => {
    const src = read('components/Toaster.tsx');
    expect(src).toContain("const SOS_SCREENS = ['(tabs)/crew', '(tabs)/map', 'festival-mode'];");
    expect(src).toContain("SOS_SCREENS.includes(useSegments().join('/')) ? SOS_CLEARANCE : 0");
    const withSos = ['app/(tabs)/crew.tsx', 'app/(tabs)/map.tsx', 'app/festival-mode.tsx'];
    for (const screen of withSos) expect(read(screen)).toContain('<SosControl');
  });

  // An empty FullWindowOverlay is a full-screen native window that iOS 18 accessibility (VoiceOver, XCUITest/Maestro) treats as the whole screen, so the app tree below it goes empty.
  it('Toaster mounts the iOS overlay only while a toast is visible', () => {
    const src = read('components/Toaster.tsx');
    expect(src).toMatch(/Platform\.OS === 'ios' && visible\.length > 0 \? <FullWindowOverlay>/);
  });

  it('Toaster message is a named button, so TalkBack and VoiceOver announce it as actionable', () => {
    const src = read('components/Toaster.tsx');
    expect(src).toContain('accessibilityRole="button"');
    expect(src).toContain('accessibilityLabel={`${toast.message}. Dismiss`}');
  });

  // Android draws an RN Modal in its own window above the root view, so the root Toaster is hidden there.
  it('SheetShell and DialogShell mount an Android toast host while open', () => {
    expect(read('components/SheetShell.tsx')).toContain('{visible ? <ModalToastHost /> : null}');
    expect(read('components/DialogShell.tsx')).toContain('{visible ? <ModalToastHost /> : null}');
    const toaster = read('components/Toaster.tsx');
    expect(toaster).toContain("Platform.OS === 'android' ? <ToastHost modal /> : null");
    // The modal mirror never owns a timer or announces, so each toast is announced and dismissed once.
    expect(toaster).toContain('passive={modal}');
  });
});
