import React from 'react';
import { useFestivalModeStore } from '@festie/shared/stores/festivalModeStore';
import { LOW_POWER_COPY } from '@festie/shared/constants';
import { BatteryLow } from 'lucide-react';
import { cn } from '../../lib/utils';

interface Props {
  className?: string;
}

/**
 * Small "Saving battery" pill shown while festival low-power mode is active, so the
 * reduced-affordance state is never silent. Reads the shared persisted flag.
 * Renders nothing when low-power mode is off.
 */
export default function LowPowerIndicator({ className }: Props) {
  const lowPowerMode = useFestivalModeStore((s) => s.lowPowerMode);
  if (!lowPowerMode) return null;

  return (
    <span
      data-testid="low-power-indicator"
      className={cn(
        'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold',
        'bg-accent-aqua/15 text-accent-aqua ring-1 ring-accent-aqua/30',
        className,
      )}
    >
      <BatteryLow className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
      <span aria-hidden="true">{LOW_POWER_COPY.chip}</span>
      <span className="sr-only">{LOW_POWER_COPY.chipSpoken}</span>
    </span>
  );
}
