import { QRCodeSVG } from 'qrcode.react';
import { qrPosterLayout } from '@festie/shared/brand';
import { ORGANIZER_COPY as COPY } from '@festie/shared/constants/organizerCopy';
import { colorsDaylight, POSTER } from '@festie/shared/tokens';
import PosterLockup from '../wrap/PosterLockup';

const CLASH = "'Clash Display', system-ui, sans-serif";
const GROTESK = "'Space Grotesk', system-ui, sans-serif";

/**
 * The printed QR poster, captured to a PNG with html-to-image. Positions come from qrPosterLayout,
 * shared with the mobile poster, and every colour is a literal because CSS variables do not resolve
 * reliably in the capture.
 */
export default function FestivalLinkPoster({ name, dates, link }: { name: string; dates: string | null; link: string }) {
  const p = qrPosterLayout(name, link);
  const display = { fontFamily: CLASH, fontWeight: POSTER.weight };
  return (
    <div style={{ width: p.width, height: p.height, position: 'relative', overflow: 'hidden', backgroundColor: p.paper, color: p.ink, fontFamily: GROTESK, fontWeight: POSTER.weight, textAlign: 'left' }}>
      <svg width={p.width} height={p.cloth.height} style={{ position: 'absolute', top: 0, left: 0 }}>
        <path fill={p.cloth.color} d={p.cloth.path} />
      </svg>
      <div style={{ position: 'absolute', top: p.title.top, left: p.left, width: p.title.width, height: p.title.height, display: 'flex', flexDirection: 'column', justifyContent: 'center', color: p.cloth.ink }}>
        <div style={{ ...display, fontSize: p.title.size, lineHeight: 1.04, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' }}>
          {name}
        </div>
        {dates && <div style={{ fontSize: p.title.dateSize, marginTop: 14 }}>{dates}</div>}
      </div>
      <div style={{ ...display, position: 'absolute', top: p.heading.top, left: p.left, fontSize: p.heading.size, lineHeight: `${p.heading.line}px` }}>
        {COPY.posterHeading}
      </div>
      <div style={{ position: 'absolute', top: p.code.top, left: p.left }}>
        <QRCodeSVG value={link} size={p.code.size} level="M" fgColor={p.ink} bgColor={p.paper} marginSize={0} />
      </div>
      <div style={{ position: 'absolute', left: p.left, right: p.footer.right, bottom: p.footer.bottom, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 40 }}>
        <span style={{ minWidth: 0, overflowWrap: 'anywhere', fontSize: p.addressSize }}>{p.address}</span>
        <div style={{ flex: 'none' }}>
          <PosterLockup height={p.footer.nameHeight} palette={colorsDaylight} />
        </div>
      </div>
    </div>
  );
}
