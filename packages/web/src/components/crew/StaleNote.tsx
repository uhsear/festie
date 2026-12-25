import { useEffect, useRef, useState } from 'react';
import { STATUS_ROW_COPY } from '@festie/shared/constants/statusRowCopy';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import Button from '../ui/Button';

/**
 * Shown above cached crew data when a background refetch fails. The live region is always
 * mounted, because most screen readers skip one that appears already filled.
 * The retry button shows "Refreshing…" while an `onRetry` that returns a promise is pending.
 */
export default function StaleNote({ show, onRetry }: { show: boolean; onRetry: () => void | Promise<unknown> }) {
  const [refreshing, setRefreshing] = useState(false);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  const retry = () => {
    setRefreshing(true);
    void Promise.resolve(onRetry())
      .catch(() => {})
      .finally(() => {
        if (mounted.current) setRefreshing(false);
      });
  };

  return (
    <div role="status" className="empty:sr-only">
      {show && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text-secondary">
          {STATUS_ROW_COPY.staleRefresh}
          <Button variant="quiet" type="button" disabled={refreshing} onClick={retry}>
            {refreshing ? 'Refreshing…' : RETRY_LABEL}
          </Button>
        </p>
      )}
    </div>
  );
}
