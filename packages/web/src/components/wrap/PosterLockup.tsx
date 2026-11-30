import {
  FESTIE_LOCKUP_HORIZONTAL_ASPECT,
  FESTIE_LOCKUP_HORIZONTAL_VIEWBOX,
  festieLockupHorizontalLayers,
} from '@festie/shared/brand';
import { colors } from '@festie/shared/tokens';

const LAYERS = festieLockupHorizontalLayers(colors);

/**
 * The horizontal Festie lockup, drawn inline from path data so the poster capture needs no image fetch
 * and no font. Posters are Stage artwork in both themes. `height` is the lockup box height in poster px.
 */
export default function PosterLockup({ height }: { height: number }) {
  return (
    <svg
      data-poster="lockup"
      width={height * FESTIE_LOCKUP_HORIZONTAL_ASPECT}
      height={height}
      viewBox={FESTIE_LOCKUP_HORIZONTAL_VIEWBOX}
      style={{ display: 'block' }}
      role="img"
      aria-label="Festie"
    >
      {LAYERS.map((layer) => (
        <g key={layer.transform} transform={layer.transform}>
          {layer.parts.map((part) => (
            <path key={part.d} fill={part.fill} fillRule="evenodd" d={part.d} />
          ))}
        </g>
      ))}
    </svg>
  );
}
