import type { CSSProperties } from 'react';
import { POSTER } from '@festie/shared/tokens';
import { posterTextSize } from '@festie/shared/utils';

const { font, layout } = POSTER;
const CLASH = "'Clash Display', system-ui, sans-serif";

/** At most `lines` lines, then an ellipsis. */
export const clampLines = (lines: number): CSSProperties => ({
  display: '-webkit-box',
  WebkitBoxOrient: 'vertical',
  WebkitLineClamp: lines,
  overflow: 'hidden',
  overflowWrap: 'anywhere',
});

/**
 * The one dominant typographic object on a share poster, in `ink` on the flag: a short value at
 * POSTER.dominantSize and its label. A title without a value is the label alone, on up to four lines.
 */
export default function PosterDominant({ value, label, ink }: { value?: string; label: string; ink: string }) {
  return (
    <>
      {value && (
        <div
          data-poster="dominant"
          style={{
            position: 'absolute',
            top: layout.dominantTop,
            left: layout.left,
            width: layout.titleWidth,
            height: layout.dominantHeight,
            fontFamily: CLASH,
            fontSize: POSTER.dominantSize,
            fontWeight: POSTER.weight,
            lineHeight: `${layout.dominantHeight}px`,
            color: ink,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
          }}
        >
          {value}
        </div>
      )}
      <div
        style={{
          position: 'absolute',
          top: value ? layout.labelTop : layout.headlineTop,
          left: layout.left,
          width: layout.titleWidth,
          fontFamily: CLASH,
          fontSize: posterTextSize(label, layout.titleWidth, font.label, font.longLabel),
          fontWeight: POSTER.weight,
          lineHeight: POSTER.line,
          color: ink,
          ...clampLines(value ? 2 : 4),
        }}
      >
        {label}
      </div>
    </>
  );
}
