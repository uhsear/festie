import React, { memo } from 'react';
import Avatar from '../ui/Avatar';
import { cn } from '../../lib/utils';

interface CompareColumnProps {
  id: string;
  name: string | undefined;
  isMe: boolean;
  color: string;
  /** Few enough columns that a long name fits: from lg up the table does not scroll sideways. */
  roomy?: boolean;
}

export default memo(function CompareColumn({ name, isMe, color, roomy }: CompareColumnProps) {
  return (
    <th scope="col" className="sticky top-0 z-20 bg-bg-primary py-2 px-2 text-center min-w-[96px]">
      <div className="flex flex-col items-center gap-1">
        <Avatar name={name || 'User'} size="sm" />
        <span
          className={cn('text-[length:var(--font-size-12)] normal-case font-medium text-text-secondary truncate max-w-[96px]', roomy && 'lg:max-w-48')}
          title={isMe ? undefined : name}
        >
          {isMe ? 'You' : name || 'Member'}
        </span>
        <span
          className="block h-[3px] w-full rounded-full"
          style={{ background: color }}
          data-testid="compare-column-bar"
          aria-hidden="true"
        />
      </div>
    </th>
  );
});
