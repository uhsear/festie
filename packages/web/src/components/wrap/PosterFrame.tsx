import type { ReactNode } from 'react';
import { clothPath } from '@festie/shared/brand';
import { POSTER } from '@festie/shared/tokens';
import { inkOn, posterBand } from '@festie/shared/utils';
import PosterDominant, { clampLines } from './PosterDominant';
import PosterLockup from './PosterLockup';

interface Props {
  festivalName: string;
  kicker: string;
  /** The big value and its label. A card with no value shows the label alone. */
  title: { value?: string; label: string };
  byline?: string | null;
  /** The "@name" that opens `byline`. Only this part is cut when the line is too long, so the dates stay whole. */
  handle?: string | null;
  children: ReactNode;
}

const CLOTH_PATH = clothPath(POSTER.cloth);
const oneLine = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const;

/**
 * Fixed 1080x1920 share-poster frame: the title on a flag in the festival colour, a body that starts
 * at a fixed y, and a footer with the festival and the Festie name. Inline styles only, because CSS
 * variables do not resolve reliably in html-to-image. The mobile frame places the same boxes from
 * POSTER.layout, so a card matches on both apps.
 */
export default function PosterFrame({ festivalName, kicker, title, byline, handle, children }: Props) {
  const { font, colors, layout, cloth, line, detailLine } = POSTER;
  const { colour } = posterBand(festivalName);
  const ink = inkOn(colour);
  return (
    <div
      style={{
        position: 'relative',
        width: POSTER.width,
        height: POSTER.height,
        background: colors.ground,
        color: colors.text,
        fontFamily: 'Space Grotesk, system-ui, -apple-system, sans-serif',
        textAlign: 'left',
        overflow: 'hidden',
      }}
    >
      <svg data-poster="band" width={POSTER.width} height={cloth.y + cloth.foot} style={{ position: 'absolute', top: 0, left: 0 }} aria-hidden="true">
        <path fill={colour} d={CLOTH_PATH} />
      </svg>
      <header>
        <div
          style={{ position: 'absolute', top: layout.kickerTop, left: layout.left, width: layout.titleWidth, fontSize: font.kicker, fontWeight: POSTER.weight, lineHeight: line, color: ink, ...oneLine }}
        >
          {kicker}
        </div>
        <PosterDominant {...title} ink={ink} />
      </header>

      <section style={{ position: 'absolute', top: layout.bodyTop, left: layout.left, width: layout.bodyWidth }}>{children}</section>

      <footer
        style={{ position: 'absolute', left: layout.left, bottom: layout.footerBottom, width: layout.bodyWidth, display: 'flex', alignItems: 'flex-end', gap: layout.footerGap }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontFamily: "'Clash Display', system-ui, sans-serif",
              fontSize: festivalName.length > layout.festivalChars ? font.longFestival : font.festival,
              fontWeight: POSTER.weight,
              lineHeight: line,
              ...clampLines(2),
            }}
          >
            {festivalName}
          </div>
          {byline && (
            <div style={{ display: 'flex', fontSize: font.detail, lineHeight: `${detailLine}px`, color: colors.secondary, marginTop: 8 }}>
              {handle && <span style={{ minWidth: 0, ...oneLine }}>{handle}</span>}
              <span style={{ flexShrink: 0, whiteSpace: 'pre' }}>{byline.slice(handle?.length ?? 0)}</span>
            </div>
          )}
        </div>
        <div style={{ flexShrink: 0, marginBottom: layout.markInset, marginRight: layout.markInset }}>
          <PosterLockup height={layout.markSize} />
        </div>
      </footer>
    </div>
  );
}
