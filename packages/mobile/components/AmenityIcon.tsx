import Svg, { Path, Rect } from 'react-native-svg';
import { AMENITY_ICON_STROKE, amenityGlyph, amenityIconPath } from '@festie/shared/utils';
import { useUIStore } from '@festie/shared/stores';
import type { AmenityType } from '@festie/shared/types';
import { useTokens } from '../hooks/useTokens';

interface AmenityIconProps {
  type: AmenityType;
  size: number;
  /** The ink of the lines. First aid has its own colours on every screen and does not take it. */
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
      {type === 'medical' ? (
        <FirstAid rim={size > EDITOR_SIZE} />
      ) : (
        <Path
          d={amenityIconPath(type)}
          fill="none"
          stroke={color}
          strokeWidth={AMENITY_ICON_STROKE}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </Svg>
  );
}

/** The map editor draws its icons at this size on a disc of the type's own colour, where a rim would show as a box. */
const EDITOR_SIZE = 14;

/** A white cross on a green plate, the sign of first aid. Red on the map means SOS or no-go only. */
function FirstAid({ rim }: { rim: boolean }) {
  const t = useTokens();
  const theme = useUIStore((s) => s.theme);
  const white = t.colors.text.onAccent;
  return (
    <>
      <Rect
        x={0.75}
        y={0.75}
        width={22.5}
        height={22.5}
        rx={7}
        fill={amenityGlyph('medical', theme).color}
        stroke={white}
        strokeWidth={rim ? 1.1 : 0}
        strokeOpacity={0.5}
      />
      <Path d="M12 6.5v11M6.5 12h11" stroke={white} strokeWidth={4.6} strokeLinecap="round" />
    </>
  );
}
