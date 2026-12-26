// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { leaveToDialogOnTop } from '../../../lib/dialogOnTop';

/** Closes an open card or list of the map on Escape, but not when the key belongs to a dialog on top. */
export function useEscape(active: boolean, box: RefObject<HTMLElement | null>, close: () => void) {
  const latest = useRef(close);
  useLayoutEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const dialog = e.target instanceof Element ? e.target.closest('[role="dialog"], [role="alertdialog"], [aria-modal="true"]') : null;
      if (dialog && dialog !== box.current) return;
      leaveToDialogOnTop(e, box.current);
      if (!e.defaultPrevented) latest.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, box]);
}
