import { memo } from 'react';
import type { ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { FESTIE_ICON_VIEWBOX } from '@festie/shared/brand/icons';
import { SIGNS, SIGN_STROKE, type SignName } from '@festie/shared/brand/signs';

interface SignProps {
  name: SignName;
  /** `iconSize.sm` beside words, `iconSize.md` in a row or a button, `iconSize.lg` alone. */
  size: number;
  color: ColorValue;
  /** Fills the shape, for a selected or picked state. */
  filled?: boolean;
}

/** A sign of the app, the drawing the web shows for the same meaning. Decorative: pair it with a label. Tabs, picks, clash and meeting points are a FestieIcon. */
function Sign({ name, size, color, filled = false }: SignProps) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox={FESTIE_ICON_VIEWBOX}
      fill={filled ? color : 'none'}
      stroke={color}
      strokeWidth={SIGN_STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {SIGNS[name].map((d) => (
        <Path key={d} d={d} />
      ))}
    </Svg>
  );
}

// Long lists draw several per row.
export default memo(Sign);
