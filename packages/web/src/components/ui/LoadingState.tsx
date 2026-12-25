import WavingFlag from './WavingFlag';
import { cn } from '../../lib/utils';

/**
 * A page or panel that loads: the waving flag over its label. The label is a live status for screen readers. A list
 * that knows its shape draws Skeletons instead.
 */
export default function LoadingState({ label, className }: { label: string; className?: string }) {
  return (
    <div role="status" className={cn('flex min-h-[200px] flex-col items-center justify-center gap-3 px-6 py-6', className)}>
      <WavingFlag />
      <p className="text-center text-base text-text-secondary">{label}</p>
    </div>
  );
}
