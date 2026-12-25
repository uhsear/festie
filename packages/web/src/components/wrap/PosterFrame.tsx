import { Fragment, type ReactNode } from 'react';
import { FESTIE_ICON_VIEWBOX, festieIconParts } from '@festie/shared/brand';
import { POSTER_FACES, POSTER_LINE, baselineEm, spaced } from '@festie/shared/utils/posterType';
import type { SharePoster } from '@festie/shared/utils/sharePoster';
import PosterLockup from './PosterLockup';

const FAMILY = { clash: "'Clash Display', system-ui, sans-serif", grotesk: "'Space Grotesk', system-ui, sans-serif" };

/**
 * Draws one share picture from the shared model: a Wrap card, the Crew Wrap or the QR poster. The model decides every
 * position, so nothing here does. `children` go on top. Inline styles only, because CSS variables do not resolve
 * reliably in html-to-image.
 */
export default function PosterFrame({ model, children }: { model: SharePoster; children?: ReactNode }) {
  const { width, height, logo } = model;
  const u = width / 100;
  const px = (v: number) => `${v * u}px`;
  return (
    // The model measured its lines without the page's own letter and word spacing.
    <div style={{ position: 'relative', overflow: 'hidden', width, height, backgroundColor: model.ground, textAlign: 'left', letterSpacing: 0, wordSpacing: 0 }}>
      {/* One piece, not `model.windows`: those are for Android, and their cuts show as lines in the scaled preview. */}
      <svg data-poster="cloth" width={width} height={height} viewBox={`0 0 100 ${height / u}`} style={{ position: 'absolute', left: 0, top: 0 }} aria-hidden="true">
        {model.paths.map((p) => (
          <path key={p.d} fill={p.fill} d={p.d} />
        ))}
      </svg>
      {model.icons.map((i) => (
        <svg
          key={`${i.x} ${i.y}`}
          data-poster={i.icon}
          width={i.s * u}
          height={i.s * u}
          viewBox={FESTIE_ICON_VIEWBOX}
          fill={i.color}
          stroke={i.color}
          strokeWidth={2}
          strokeLinejoin="round"
          style={{ position: 'absolute', left: px(i.x), top: px(i.y) }}
          aria-hidden="true"
        >
          {festieIconParts(i.icon).map((part) => (
            <path key={part.d} {...part} />
          ))}
        </svg>
      ))}
      {model.texts.map((t) => (
        <Fragment key={`${t.x} ${t.base} ${t.t}`}>
          <div
            data-face={t.face}
            style={{
              position: 'absolute',
              top: px(t.base - baselineEm(t.face) * t.s),
              ...(t.align === 'right' ? { right: px(100 - t.x) } : { left: px(t.x) }),
              whiteSpace: 'pre',
              fontFamily: FAMILY[POSTER_FACES[t.face].family],
              fontWeight: POSTER_FACES[t.face].weight,
              fontSize: px(t.s),
              lineHeight: POSTER_LINE,
              color: t.fill,
            }}
          >
            {spaced(t.t, t.face)}
          </div>
          {/* A name on two lines stays two words in the text of the picture. */}{' '}
        </Fragment>
      ))}
      <div style={{ position: 'absolute', left: px(logo.x), top: px(logo.y) }}>
        <PosterLockup height={logo.height * u} oneInk />
      </div>
      {children}
    </div>
  );
}
