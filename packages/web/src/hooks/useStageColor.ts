import { useCallback } from 'react';
import { resolveStageColor } from '@festie/shared/utils';

/**
 * Stage colour by id, with shared's platform-neutral fallback mapped to the web muted CSS var.
 * Takes the getter from `useFestival()` so a caller that already uses that hook does not subscribe twice.
 */
export function useStageColor(getStageColorRaw: (stageId: string) => string): (stageId: string) => string {
  return useCallback(
    (stageId: string) => resolveStageColor(getStageColorRaw(stageId), 'var(--color-text-muted)'),
    [getStageColorRaw],
  );
}
