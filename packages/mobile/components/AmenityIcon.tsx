import Svg, { Path } from 'react-native-svg';
import { AMENITY_ICON_STROKE, amenityIconPath } from '@festie/shared/utils';
import type { AmenityType } from '@festie/shared/types';

interface AmenityIconProps {
  type: AmenityType;
  size: number;
  color: string;
}

/** The shared map icon of an amenity type. Decorative: the text beside it names the type. */
export default function AmenityIcon({ type, size, color }: AmenityIconProps) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Path
        d={amenityIconPath(type)}
        fill="none"
        stroke={color}
        strokeWidth={AMENITY_ICON_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
