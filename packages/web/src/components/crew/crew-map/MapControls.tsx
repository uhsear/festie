// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import type { CSSProperties, ReactNode, Ref } from 'react';
import { AlertTriangle, Minus, Plus } from 'lucide-react';
import type { FestivalMapPage } from '@festie/shared/map/mapPage';
import { MAP_COPY } from '@festie/shared/utils';
import { cn } from '@/lib/utils';
import Button from '../../ui/Button';
import IconButton from '../../ui/IconButton';
import type { MapStatus } from './mapDom';
import { cameraDuration } from './mapMotion';

/** The solid round ground of a button over the map. It is an obstacle for the marks through `covers`. */
export function Floating({ children, className, style, ref }: { children: ReactNode; className?: string; style?: CSSProperties; ref?: Ref<HTMLDivElement> }) {
  return (
    <div
      ref={ref}
      style={style}
      className={cn(
        'absolute z-[2] flex overflow-hidden rounded-full border border-border-edge bg-bg-card shadow-[0_2px_8px_var(--color-shade-7)] [&>button]:min-h-[46px] [&>button]:min-w-[46px] [&>button]:rounded-full',
        className,
      )}
    >
      {children}
    </div>
  );
}

const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** For people who do not pinch. On the dock's map they show only while the keyboard is on them. */
export function ZoomButtons({ page, className, style }: { page: FestivalMapPage | null; className?: string; style?: CSSProperties }) {
  if (!page) return null;
  const by = (step: number) => () => {
    const { map } = page;
    map.easeTo({ center: map.getCenter(), zoom: map.getZoom() + step, duration: cameraDuration(), easing: easeOut });
  };
  return (
    <Floating className={cn('flex-col', className)} style={style}>
      <IconButton icon={<Plus className="size-5" aria-hidden="true" />} label="Zoom in" onClick={by(1)} />
      <IconButton icon={<Minus className="size-5" aria-hidden="true" />} label="Zoom out" onClick={by(-1)} />
    </Floating>
  );
}

/** Until the first picture is there, and when there will be none. */
export function MapState({ status, onRetry }: { status: MapStatus; onRetry: () => void }) {
  if (status === 'ready') return null;
  if (status === 'pending') {
    return (
      <p aria-hidden="true" className="absolute inset-x-0 top-1/3 text-center text-sm text-text-secondary">
        {MAP_COPY.loading}
      </p>
    );
  }
  return (
    <div role="alert" className="absolute inset-x-4 top-1/4 z-[1] mx-auto flex max-w-xs flex-col items-center gap-3 text-center">
      <AlertTriangle className="size-8 text-accent-amber" aria-hidden="true" />
      <p className="text-sm text-text-primary">{MAP_COPY.loadError}</p>
      <Button variant="secondary" onClick={onRetry}>
        {MAP_COPY.tryAgain}
      </Button>
    </div>
  );
}
