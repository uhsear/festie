import { useRef, useState } from 'react';
import { useIsFocused, usePreventRemove } from 'expo-router';
import { useAuthStore } from '@festie/shared/stores';
import { LEAVE_COPY, type UnsavedWork } from '@festie/shared/constants/leaveCopy';
import ConfirmDialog from './ConfirmDialog';

/**
 * Keeps the screen open while `dirty` is true: the header Back, the iOS swipe, Android's back button and a link to a
 * tab all ask first. The screen draws the question while `asking` is true, so `dirty` must be false in a state that
 * does not draw it: otherwise Back does nothing there.
 */
export function useLeaveGuard(dirty: boolean) {
  const [asking, setAsking] = useState(false);
  const [left, setLeft] = useState(false);
  const focused = useIsFocused();
  const goOn = useRef<(() => void) | null>(null);
  const stopGuard = usePreventRemove(dirty && !left, ({ repeat }) => {
    // Signed out, also by the server: the work cannot be saved any more, and the sign-in page must open.
    if (!useAuthStore.getState().user) {
      setLeft(true);
      repeat();
      return;
    }
    goOn.current = repeat;
    setAsking(true);
  });
  /** Lets the next navigation through. Call it just before a finished exit. */
  const allowLeave = () => {
    setLeft(true);
    stopGuard();
  };
  return {
    // The question is a native window above every screen. It waits while an SOS covers this one.
    asking: asking && focused,
    ask: () => setAsking(true),
    stay: () => {
      goOn.current = null;
      setAsking(false);
    },
    allowLeave,
    /** Goes on with what was held, or runs `leave` when the screen's own button asked. */
    discard: (leave?: () => void) => {
      const go = goOn.current ?? leave;
      goOn.current = null;
      setAsking(false);
      allowLeave();
      go?.();
    },
  };
}

/**
 * useLeaveGuard with the shared question. Render the returned `leaveDialog` once in the screen. Pass `work` so the
 * question names what would be lost.
 */
export function useUnsavedGuard(dirty: boolean, work?: UnsavedWork) {
  const guard = useLeaveGuard(dirty);
  const leaveDialog = (
    <ConfirmDialog
      visible={guard.asking}
      title={LEAVE_COPY.title}
      message={LEAVE_COPY.body(work)}
      cancelLabel={LEAVE_COPY.stay}
      confirmLabel={LEAVE_COPY.discard}
      destructive
      onCancel={guard.stay}
      onConfirm={() => guard.discard()}
    />
  );
  return { leaveDialog };
}
