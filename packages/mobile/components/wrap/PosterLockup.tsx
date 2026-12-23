import Svg, { Path } from 'react-native-svg';
import { festieNameArt } from '@festie/shared/brand';
import { colors } from '@festie/shared/tokens';

const NAME = festieNameArt(colors);

/**
 * The one-line Festie name for the share posters, drawn from the shared path data, so it needs no
 * image asset and no font. Mirrors web PosterLockup. `height` is the drawing height in poster px.
 */
export default function PosterLockup({ height }: { height: number }) {
  return (
    <Svg width={height * NAME.aspect} height={height} viewBox={NAME.viewBox} accessibilityLabel="Festie">
      {NAME.parts.map((part) => (
        <Path key={part.d} fill={part.fill} d={part.d} />
      ))}
    </Svg>
  );
}
