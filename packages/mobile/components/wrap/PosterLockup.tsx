import Svg, { G, Path } from 'react-native-svg';
import {
  FESTIE_LOCKUP_HORIZONTAL_ASPECT,
  FESTIE_LOCKUP_HORIZONTAL_VIEWBOX,
  festieLockupHorizontalLayers,
} from '@festie/shared/brand';
import { colors } from '@festie/shared/tokens';

const LAYERS = festieLockupHorizontalLayers(colors);

/**
 * The horizontal Festie lockup for the share posters, drawn from the shared path data, so it needs no
 * image asset and no font. Mirrors web PosterLockup. `height` is the lockup box height in poster px.
 */
export default function PosterLockup({ height }: { height: number }) {
  return (
    <Svg
      width={height * FESTIE_LOCKUP_HORIZONTAL_ASPECT}
      height={height}
      viewBox={FESTIE_LOCKUP_HORIZONTAL_VIEWBOX}
      accessibilityLabel="Festie"
    >
      {LAYERS.map((layer) => (
        <G key={layer.transform} transform={layer.transform}>
          {layer.parts.map((part) => (
            <Path key={part.d} fill={part.fill} fillRule="evenodd" d={part.d} />
          ))}
        </G>
      ))}
    </Svg>
  );
}
