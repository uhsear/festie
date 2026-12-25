import { PROVIDER_MARKS } from '@festie/shared/brand/providerMarks';
import type { ProviderName } from '@festie/shared/types';
import { cn } from '../../lib/utils';

/** The mark of Google, Apple or Discord, decorative (pair it with the name). Google keeps its own colours. */
export default function ProviderMark({ provider, className }: { provider: ProviderName; className?: string }) {
  const { viewBox, parts } = PROVIDER_MARKS[provider];
  return (
    <svg viewBox={viewBox} className={cn('w-5 h-5 shrink-0', className)} aria-hidden="true">
      {parts.map(({ d, fill }) => (
        <path key={d} d={d} fill={fill ?? 'currentColor'} />
      ))}
    </svg>
  );
}
