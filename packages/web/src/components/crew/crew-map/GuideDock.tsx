// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useLayoutEffect, useRef } from 'react';
import { cn } from '../../../lib/utils';
import type { MapDockSlot, MapGuide } from './FestivalMap';
import GuideLine from './GuideLine';

/** Space round the dock, as MapDock has it. */
const GAP = { phone: 8, compact: 8, panel: 12 } as const;

/** "Guide me" in the place of the dock: the same ground, and the map hears how much of it is covered. */
export default function GuideDock({ dock, guide }: { dock: MapDockSlot; guide: MapGuide }) {
  const { shape } = dock.model;
  const { onHeight, top } = dock;
  const gap = GAP[shape.form];
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const tell = () => onHeight(el.offsetHeight + gap);
    tell();
    const observer = new ResizeObserver(tell);
    observer.observe(el);
    return () => observer.disconnect();
  }, [gap, onHeight]);
  // The guide goes away with the button that had the focus, so the dock that comes back takes it.
  const leave = (go: () => void) => () => {
    const map = ref.current?.parentElement;
    go();
    requestAnimationFrame(() => map?.querySelector<HTMLElement>('[data-dock-key]')?.focus({ preventScroll: true }));
  };
  return (
    <div
      ref={ref}
      data-testid="guide-dock"
      className={cn(
        'absolute z-[3] overflow-y-auto overscroll-contain rounded-xl border border-border-edge bg-bg-card p-2 shadow-lg',
        shape.panelWidth === null ? 'inset-x-[8px]' : 'left-[12px]',
      )}
      style={{ bottom: gap, width: shape.panelWidth ?? undefined, maxHeight: `calc(100% - ${top + gap}px)` }}
    >
      <GuideLine {...guide} onChangePlace={leave(guide.onChangePlace)} onEnd={leave(guide.onEnd)} />
    </div>
  );
}
