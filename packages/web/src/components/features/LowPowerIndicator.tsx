import React from 'react';
import { useFestivalModeStore } from '@festie/shared/stores/festivalModeStore';
import { LOW_POWER_COPY } from '@festie/shared/constants';
import { BatteryLow } from 'lucide-react';
import QuietFact from '../ui/QuietFact';

interface Props {
  className?: string;
}

/**
 * "Saving battery" while festival low-power mode is active, so the
 * reduced-affordance state is never silent. Reads the shared persisted flag.
 * Renders nothing when low-power mode is off.
 */
export default function LowPowerIndicator({ className }: Props) {
  const lowPowerMode = useFestivalModeStore((s) => s.lowPowerMode);
  if (!lowPowerMode) return null;

  return (
    <span data-testid="low-power-indicator" className={className}>
      <QuietFact sign={<BatteryLow />}>
        <span aria-hidden="true">{LOW_POWER_COPY.chip}</span>
        <span className="sr-only">{LOW_POWER_COPY.chipSpoken}</span>
      </QuietFact>
    </span>
  );
}
