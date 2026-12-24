import type { ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { FESTIE_ICON_TAB_STROKE, FESTIE_ICON_VIEWBOX, festieIconParts, type FestieIconName } from '@festie/shared/brand';

interface FestieIconProps {
  name: FestieIconName;
  size: number;
  color: ColorValue;
  /** The solid cut, for a selected or picked state. */
  solid?: boolean;
}

/** One of Festie's own icons, decorative (pair it with a label). The native tab bar cannot draw it: it takes the PNGs in assets/tabs. */
export default function FestieIcon({ name, size, color, solid = false }: FestieIconProps) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox={FESTIE_ICON_VIEWBOX}
      fill={solid ? color : 'none'}
      fillRule="evenodd"
      stroke={color}
      strokeWidth={FESTIE_ICON_TAB_STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessible={false}
      importantForAccessibility="no"
    >
      {festieIconParts(name, solid).map((part) => (
        <Path key={part.d} {...part} />
      ))}
    </Svg>
  );
}
