import type { ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { PROVIDER_MARKS } from '@festie/shared/brand/providerMarks';
import type { ProviderName } from '@festie/shared/types';

interface ProviderMarkProps {
  provider: ProviderName;
  size: number;
  /** The ink of Apple and Discord. Google keeps its own colours. */
  color: ColorValue;
}

/** The mark of Google, Apple or Discord, decorative (pair it with the name). */
export default function ProviderMark({ provider, size, color }: ProviderMarkProps) {
  const { viewBox, parts } = PROVIDER_MARKS[provider];
  return (
    <Svg width={size} height={size} viewBox={viewBox} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {parts.map(({ d, fill }) => (
        <Path key={d} d={d} fill={fill ?? color} />
      ))}
    </Svg>
  );
}
