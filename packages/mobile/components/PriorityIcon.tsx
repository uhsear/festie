import { memo } from 'react';
import Svg, { Path } from 'react-native-svg';
import { FESTIE_ICON_VIEWBOX, festieIconParts } from '@festie/shared/brand/icons';
import type { Priority } from '@festie/shared/types';
import { priorityMarkName } from '../lib/prioritySymbol';

interface PriorityIconProps {
  priority: Priority;
  size: number;
  color: string;
  /** Solid means this is your pick. Outline means you can pick it. */
  filled?: boolean;
}

/** The single priority mark on the phone, the same drawing as web. Decorative: pair it with a label. */
function PriorityIcon({ priority, size, color, filled = false }: PriorityIconProps) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox={FESTIE_ICON_VIEWBOX}
      fill={filled ? color : 'none'}
      stroke={color}
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {festieIconParts(priorityMarkName(priority)).map((part) => (
        <Path key={part.d} d={part.d} />
      ))}
    </Svg>
  );
}

// Long lists draw one per row.
export default memo(PriorityIcon);
