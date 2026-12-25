import { useEffect, useRef, useState } from 'react';
import { useNavigation } from 'expo-router';
import { LEAVE_COPY, type UnsavedWork } from '@festie/shared/constants/leaveCopy';
import ConfirmDialog from './ConfirmDialog';

interface LeaveGuardNavigation {
  addListener: (
    type: 'beforeRemove',
    listener: (e: { preventDefault: () => void; data: { action: unknown } }) => void,
  ) => () => void;
  dispatch: (action: never) => void;
}

/**
 * Holds the header back, the iOS swipe and Android hardware back while `dirty` is true and asks first.
 * Render the returned `leaveDialog` once in the screen. Pass `work` so the question names what would be lost.
 */
export function useUnsavedGuard(dirty: boolean, work?: UnsavedWork) {
  // beforeRemove is a documented React Navigation event that expo-router's useNavigation types leave out.
  const navigation = useNavigation() as unknown as LeaveGuardNavigation;
  const dirtyRef = useRef(dirty);
  const blocked = useRef<unknown>(null);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (!dirtyRef.current) return;
        e.preventDefault();
        blocked.current = e.data.action;
        setAsking(true);
      }),
    [navigation],
  );
  const leaveDialog = (
    <ConfirmDialog
      visible={asking}
      title={LEAVE_COPY.title}
      message={LEAVE_COPY.body(work)}
      cancelLabel={LEAVE_COPY.stay}
      confirmLabel={LEAVE_COPY.discard}
      destructive
      onCancel={() => setAsking(false)}
      onConfirm={() => {
        setAsking(false);
        dirtyRef.current = false;
        if (blocked.current) navigation.dispatch(blocked.current as never);
      }}
    />
  );
  return { leaveDialog };
}
