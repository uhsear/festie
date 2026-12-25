import { cn } from '../../lib/utils';
import type { StageBadgeVariant } from '../../lib/stageBadgeStyle';
import StageName from './StageName';

export { CHIP_TINT_ALPHA, getStageBadgeStyle, inactiveChipTextColor, stageTextColor } from '../../lib/stageBadgeStyle';

interface StageBadgeProps {
  stageName: string;
  stageColor: string;
  /** `pick`: 12px, the size of the time beside it in the old pick rows. */
  variant?: Exclude<StageBadgeVariant, 'chip'>;
  className?: string;
}

/** Old name of StageName, kept for its callers. New code uses StageName. */
export default function StageBadge({ stageName, stageColor, variant, className }: StageBadgeProps) {
  return (
    <StageName
      name={stageName}
      color={stageColor}
      className={cn(variant === 'pick' && 'text-[length:var(--font-size-12)]', className)}
    />
  );
}
