import Svg, { Path } from 'react-native-svg';
import { FESTIE_ICON_VIEWBOX } from '@festie/shared/brand/icons';

/** The four Lucide signs that StatusWord and Row draw, under their Lucide names. The web imports the same ones. */
const SIGNS = {
  check: 'M20 6 9 17l-5-5',
  'chevron-right': 'm9 18 6-6-6-6',
  'circle-alert': 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0ZM12 8v4M12 16h.01',
  'external-link': 'M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
} as const;

/** Decorative: pair it with words. */
export default function KitSign({ name, size, color }: { name: keyof typeof SIGNS; size: number; color: string }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox={FESTIE_ICON_VIEWBOX}
      fill="none"
      stroke={color}
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Path d={SIGNS[name]} />
    </Svg>
  );
}
