import type { ReactNode } from 'react';
import { FESTIE_ICON_VIEWBOX, festieIconParts, festieNameArt } from '@festie/shared/brand';
import { colors, colorsDaylight } from '@festie/shared/tokens';
import type { PosterModel, PosterText } from '@festie/shared/utils/dayPoster';
import { POSTER_FACES, POSTER_LINE, baselineEm, spaced } from '@festie/shared/utils/posterType';

const FAMILY = { clash: "'Clash Display', system-ui, sans-serif", grotesk: "'Space Grotesk', system-ui, sans-serif" };
/** Stroke of the pick and clash icons that carry no width of their own. */
const ICON_STROKE = 2.4;
/** Where `x` of a text is on its line: the left edge, the right edge or the centre. */
const alignAt = (px: (u: number) => string, { x, align }: PosterText) => ({
  ...(align === 'right' ? { right: px(100 - x) } : { left: px(x) }),
  ...(align === 'center' && { transform: 'translateX(-50%)' }),
});

/**
 * Draws one exported picture from the shared model: lock screen, Story or print. The model decides every position,
 * so nothing here does. `children` go on top, for the grid of a full day. Colours are literal values because
 * html-to-image does not resolve CSS custom properties reliably.
 */
export default function ScheduleImagePoster({ model, children }: { model: PosterModel; children?: ReactNode }) {
  const { width, height, sheet, logo } = model;
  const U = width / 100;
  const px = (u: number) => `${u * U}px`;
  const name = festieNameArt(logo.ink === 'daylight' ? colorsDaylight : colors);
  return (
    // The model measured its lines without the page's own letter and word spacing.
    <div style={{ position: 'relative', overflow: 'hidden', width, height, backgroundColor: model.ground, letterSpacing: 0, wordSpacing: 0 }}>
      {sheet && <div style={{ position: 'absolute', left: 0, right: 0, top: px(sheet.y), bottom: 0, backgroundColor: sheet.color }} />}
      {/* One piece, not `model.windows`: those are for Android, and their cuts show as lines in the scaled preview. */}
      <svg data-poster="cloth" width={width} height={height} viewBox={`0 0 100 ${height / U}`} style={{ position: 'absolute', left: 0, top: 0 }} aria-hidden="true">
        {model.paths.map((p) => (
          <path key={p.d} fill={p.fill} d={p.d} />
        ))}
      </svg>
      {model.bars.map((b) => (
        <div
          key={b.y}
          style={{ position: 'absolute', left: px(b.x), top: px(b.y), width: px(b.w), height: px(b.h), borderRadius: px(b.w), backgroundColor: b.color }}
        />
      ))}
      {model.icons.map((i) => (
        <svg
          key={`${i.x} ${i.y}`}
          data-poster={i.icon}
          width={i.s * U}
          height={i.s * U}
          viewBox={FESTIE_ICON_VIEWBOX}
          fill={i.solid ? i.color : 'none'}
          stroke={i.color}
          strokeWidth={ICON_STROKE}
          strokeLinejoin="round"
          strokeLinecap="round"
          style={{ position: 'absolute', left: px(i.x), top: px(i.y) }}
          aria-hidden="true"
        >
          {festieIconParts(i.icon).map((part) => (
            <path key={part.d} {...part} />
          ))}
        </svg>
      ))}
      {model.texts.map((t) => (
        <div
          key={`${t.x} ${t.base} ${t.t}`}
          data-face={t.face}
          style={{
            position: 'absolute',
            top: px(t.base - baselineEm(t.face) * t.s),
            ...alignAt(px, t),
            whiteSpace: 'pre',
            fontFamily: FAMILY[POSTER_FACES[t.face].family],
            fontWeight: POSTER_FACES[t.face].weight,
            fontSize: px(t.s),
            lineHeight: POSTER_LINE,
            fontVariantNumeric: t.face === 'time' ? 'tabular-nums' : undefined,
            color: t.fill,
          }}
        >
          {spaced(t.t, t.face)}
        </div>
      ))}
      <svg
        data-poster="lockup"
        width={logo.width * U}
        height={logo.height * U}
        viewBox={name.viewBox}
        style={{ position: 'absolute', left: px(logo.x), top: px(logo.y) }}
        role="img"
        aria-label="Festie"
      >
        {name.parts.map((part) => (
          <path key={part.d} fill={logo.ink === 'one' ? colors.text.onLightAccent : part.fill} d={part.d} />
        ))}
      </svg>
      {children}
    </div>
  );
}
