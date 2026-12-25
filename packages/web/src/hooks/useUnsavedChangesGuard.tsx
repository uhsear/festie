import React, { useCallback, useState } from 'react';
import { useBlocker } from '@tanstack/react-router';
import { LEAVE_COPY, type UnsavedWork } from '@festie/shared/constants/leaveCopy';
import ConfirmDialog from '../components/ui/ConfirmDialog';

/**
 * Asks "Discard changes?" before the admin leaves a dirty editor. Router
 * navigation (sidebar tabs, Back to app, browser back) and tab close are
 * blocked through useBlocker; in-panel buttons go through confirmLeave.
 * Pass `work` so the question names what would be lost.
 */
export function useUnsavedChangesGuard(dirty: boolean, work?: UnsavedWork) {
  const [pending, setPending] = useState<(() => void) | null>(null);
  const blocker = useBlocker({
    shouldBlockFn: () => dirty,
    enableBeforeUnload: () => dirty,
    withResolver: true,
  });

  const confirmLeave = useCallback(
    (action: () => void) => {
      if (!dirty) {
        action();
        return;
      }
      setPending(() => action);
    },
    [dirty],
  );

  const routerBlocked = blocker.status === 'blocked';
  const guardDialog = (
    <ConfirmDialog
      open={routerBlocked || pending !== null}
      onOpenChange={(open) => {
        if (open) return;
        if (routerBlocked) blocker.reset();
        setPending(null);
      }}
      title={LEAVE_COPY.title}
      description={LEAVE_COPY.body(work)}
      cancelLabel={LEAVE_COPY.stay}
      confirmLabel={LEAVE_COPY.discard}
      destructive
      onConfirm={() => {
        if (routerBlocked) blocker.proceed();
        const action = pending;
        setPending(null);
        action?.();
      }}
    />
  );

  return { confirmLeave, guardDialog };
}
