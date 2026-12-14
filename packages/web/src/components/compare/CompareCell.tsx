import React, { memo } from 'react';
import type { Priority } from '@festie/shared/types';
import { PRIORITY_SYMBOLS } from '@festie/shared/constants';
import PriorityIcon from '../ui/PriorityIcon';

// Filled coral is reserved for SOS, so Must is a coral outline with a filled coral glyph.
const PRIORITY_STYLE: Record<Priority, { bg: string; fg: string; ring?: string }> = {
  must: { bg: 'transparent', fg: 'var(--color-text-primary)', ring: 'var(--color-priority-must)' },
  'want-to-see': { bg: 'var(--color-priority-want)', fg: 'var(--color-bg-primary)' },
  maybe: { bg: 'var(--color-priority-maybe)', fg: 'var(--color-bg-primary)' },
};

interface CompareCellProps {
  priority: Priority | undefined;
  /** With no priority, renders an "Add" button instead of the dash. */
  onAdd?: () => void;
  /** Accessible name for the Add button. */
  label?: string;
}

export default memo(function CompareCell({ priority, onAdd, label }: CompareCellProps) {
  return (
    <td className="py-3 px-2 text-center align-middle">
      {priority ? (
        <span
          className="inline-flex items-center gap-1 text-[length:var(--font-size-12)] font-semibold px-2 py-1 rounded"
          style={{
            background: PRIORITY_STYLE[priority].bg,
            color: PRIORITY_STYLE[priority].fg,
            boxShadow: PRIORITY_STYLE[priority].ring ? `inset 0 0 0 1px ${PRIORITY_STYLE[priority].ring}` : undefined,
          }}
        >
          <span className={priority === 'must' ? 'inline-flex text-priority-must' : 'inline-flex'}>
            <PriorityIcon priority={priority} className="w-4 h-4" filled />
          </span>
          {PRIORITY_SYMBOLS[priority].short}
        </span>
      ) : onAdd ? (
        <button
          type="button"
          onClick={onAdd}
          aria-label={label}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-accent-aqua/70 px-3 text-[length:var(--font-size-12)] font-semibold text-accent-aqua hover:border-accent-aqua focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
        >
          Add
        </button>
      ) : (
        <span className="text-text-muted text-xs">
          <span aria-hidden="true">{'—'}</span>
          <span className="sr-only">No pick</span>
        </span>
      )}
    </td>
  );
});
