import { festieNameArt } from '@festie/shared/brand';
import { colors } from '@festie/shared/tokens';

const NAME = festieNameArt(colors);

/**
 * The one-line Festie name, drawn inline from path data so the poster capture needs no image fetch
 * and no font. Posters are Stage artwork in both themes. `height` is the drawing height in poster px.
 * A poster on white paper passes the Daylight `palette`. `oneInk` draws the whole name dark, for the aqua strip.
 */
export default function PosterLockup({ height, palette, oneInk }: { height: number; palette?: Parameters<typeof festieNameArt>[0]; oneInk?: boolean }) {
  const name = palette ? festieNameArt(palette) : NAME;
  return (
    <svg
      data-poster="lockup"
      width={height * name.aspect}
      height={height}
      viewBox={name.viewBox}
      style={{ display: 'block' }}
      role="img"
      aria-label="Festie"
    >
      {name.parts.map((part) => (
        <path key={part.d} fill={oneInk ? colors.text.onLightAccent : part.fill} d={part.d} />
      ))}
    </svg>
  );
}
