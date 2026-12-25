import Svg, { Path } from 'react-native-svg';
import { festieNameArt } from '@festie/shared/brand';
import { colors } from '@festie/shared/tokens';

const NAME = festieNameArt(colors);

/**
 * The one-line Festie name for the share posters, drawn from the shared path data, so it needs no
 * image asset and no font. Mirrors web PosterLockup. `height` is the drawing height in poster px.
 * A poster on white paper passes the Daylight `palette`. `oneInk` draws the whole name dark, for the aqua strip.
 */
export default function PosterLockup({ height, palette, oneInk }: { height: number; palette?: Parameters<typeof festieNameArt>[0]; oneInk?: boolean }) {
  const name = palette ? festieNameArt(palette) : NAME;
  return (
    <Svg width={height * name.aspect} height={height} viewBox={name.viewBox} accessibilityLabel="Festie">
      {name.parts.map((part) => (
        <Path key={part.d} fill={oneInk ? colors.text.onLightAccent : part.fill} d={part.d} />
      ))}
    </Svg>
  );
}
