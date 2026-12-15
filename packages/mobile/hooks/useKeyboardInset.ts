import { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/**
 * Android keyboard height, 0 on iOS and while the keyboard is hidden.
 *
 * `automaticallyAdjustKeyboardInsets` is iOS-only, and Android 15+ draws edge-to-edge where adjustResize
 * no longer shrinks the window, so scroll bodies add this to their bottom padding. `onShow` runs after the
 * keyboard opens, for example to scroll the focused field into view.
 */
export function useKeyboardInset(onShow?: () => void): number {
  const [inset, setInset] = useState(0);
  const onShowRef = useRef(onShow);
  useEffect(() => {
    onShowRef.current = onShow;
  });
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      setInset(e.endCoordinates.height);
      requestAnimationFrame(() => onShowRef.current?.());
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setInset(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return inset;
}
