import { ACCOUNT_COPY } from '@festie/shared/constants';
import { useUIStore } from '@festie/shared/stores/uiStore';

/**
 * Props for a control that is off while offline: disabled, and described by the account page's offline note.
 * Returns a function, so one call covers controls in a list or behind a condition.
 * A control with its own description joins ACCOUNT_COPY.offlineNoteId to it by hand.
 */
export function useOfflineControl() {
  const offlineMode = useUIStore((s) => s.offlineMode);
  return (disabled = false) => ({
    disabled: offlineMode || disabled,
    'aria-describedby': offlineMode ? ACCOUNT_COPY.offlineNoteId : undefined,
  });
}
