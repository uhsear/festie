import React, { ReactNode } from 'react';
import { usePullToRefresh } from '../../hooks/usePullToRefresh';
import PullRefreshIndicator from '../features/PullRefreshIndicator';
import { cn } from '@/lib/utils';

interface RefreshableViewProps {
  /**
   * Content to render inside the scrollable view
   */
  children: ReactNode;

  /**
   * Reloads the screen's data, such as a zustand store load
   */
  onRefresh: () => void | Promise<unknown>;

  /**
   * Optional CSS class name
   */
  className?: string;
}

/**
 * A scrollable view wrapper with integrated pull-to-refresh gesture support
 * Combines pull-to-refresh hook with a visual indicator and scrollable container
 * Prevents native mobile pull-to-refresh interference with overscroll-behavior
 *
 * @example
 * <RefreshableView onRefresh={() => selectFestival(festivalId)}>
 *   <div>Your content here</div>
 * </RefreshableView>
 */
export default function RefreshableView({
  children,
  onRefresh,
  className,
}: RefreshableViewProps) {
  const { pullProgress, isRefreshing, bind, indicatorRef } = usePullToRefresh({
    threshold: 80,
    onRefresh,
  });

  return (
    <>
      {/* Beside the view, not in it: the view slides down off the disc, and callers keep their own height rules. */}
      <PullRefreshIndicator ref={indicatorRef} progress={pullProgress} isRefreshing={isRefreshing} />
      <div {...bind} className={cn('relative overflow-y-auto overscroll-none', className)}>
        {children}
      </div>
    </>
  );
}
