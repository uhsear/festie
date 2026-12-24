import { useUndoableRemove as useSharedUndoableRemove } from '@festie/shared/hooks';
import type { WriteOutcome } from '@festie/shared/utils';
import { undoNotifier } from '../lib/undoNotifier';

// Mobile adapter: the shared hook owns the logic, toasts go to the uiStore list
// that <Toaster /> renders.
export function useUndoableRemove(commit: (id: string) => Promise<WriteOutcome>, failMessage: string) {
  return useSharedUndoableRemove(commit, failMessage, undoNotifier);
}
