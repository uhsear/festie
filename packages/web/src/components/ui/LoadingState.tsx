import Skeleton from './Skeleton';
import { cn } from '../../lib/utils';

/**
 * Loading placeholder for admin and manage panels: the label is a live status for screen
 * readers, and the skeleton lines hold the layout so the page does not jump on arrival.
 */
export default function LoadingState({ label, className }: { label: string; className?: string }) {
  return (
    <div role="status" className={cn('py-12', className)}>
      <p className="text-center text-text-muted">{label}</p>
      <div aria-hidden="true" className="mt-4 space-y-3">
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
      </div>
    </div>
  );
}
