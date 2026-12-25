import { SET_STATUS_WORD } from '@festie/shared/utils/facts';
import { SetStatus } from '@/hooks/useSetStatus';
import { cn } from '@/lib/utils';
import StatusWord from '@/components/ui/StatusWord';

interface LiveBadgeProps {
  status: SetStatus;
  label: string;
  className?: string;
}

/** The status of a set as a StatusWord. */
export default function LiveBadge({ status, label, className }: LiveBadgeProps) {
  return (
    <div className={cn('inline-flex max-w-full', className)}>
      {status === 'soon' && <span className="sr-only">Starting soon, </span>}
      <StatusWord kind={SET_STATUS_WORD[status]}>{label}</StatusWord>
    </div>
  );
}
