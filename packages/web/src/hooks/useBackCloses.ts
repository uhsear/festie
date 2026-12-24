import { useEffect } from 'react';

// TypeScript's DOM types do not have it yet.
interface Watcher {
  onclose: (() => void) | null;
  destroy: () => void;
}
type WatcherWindow = { CloseWatcher?: new () => Watcher };

/**
 * For a sheet built on Radix Dialog: while it is `open`, Android's Back closes it and the page behind it stays. Browsers
 * without CloseWatcher keep their own Back. The key press Esc never gets here, because Radix prevents its default.
 */
export function useBackCloses(open: boolean) {
  useEffect(() => {
    const { CloseWatcher } = window as WatcherWindow;
    if (!open || !CloseWatcher) return;
    let watcher: Watcher;
    const watch = () => {
      watcher = new CloseWatcher();
      watcher.onclose = () => {
        // A watcher works once, and this Back may close a dialog on top of the sheet instead of the sheet.
        watch();
        // Radix gives Escape to the top layer only, and a dialog that may not close now ignores it.
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      };
    };
    watch();
    return () => watcher.destroy();
  }, [open]);
}
