import { festieNameArt } from '@festie/shared/brand';
import { colors } from '@festie/shared/tokens';

const NAME = festieNameArt(colors);

/**
 * The one-line Festie name, drawn inline from path data so the poster capture needs no image fetch
 * and no font. Posters are Stage artwork in both themes. `height` is the drawing height in poster px.
 */
export default function PosterLockup({ height }: { height: number }) {
  return (
    <svg
      data-poster="lockup"
      width={height * NAME.aspect}
      height={height}
      viewBox={NAME.viewBox}
      style={{ display: 'block' }}
      role="img"
      aria-label="Festie"
    >
      {NAME.parts.map((part) => (
        <path key={part.d} fill={part.fill} d={part.d} />
      ))}
    </svg>
  );
}
