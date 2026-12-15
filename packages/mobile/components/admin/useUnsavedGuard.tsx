import { useEffect, useRef, useState } from 'react';
import { useNavigation } from 'expo-router';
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
 * Render the returned `leaveDialog` once in the screen.
 */
export function useUnsavedGuard(dirty: boolean) {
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
      title="Discard changes?"
      message="You have edits that are not saved. Leaving now discards them."
      confirmLabel="Discard"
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
