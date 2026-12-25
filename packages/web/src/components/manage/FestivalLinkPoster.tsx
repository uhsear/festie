import { QRCodeSVG } from 'qrcode.react';
import { qrPosterLayout } from '@festie/shared/utils/qrPoster';
import ScheduleImagePoster from '../features/ScheduleImagePoster';

/**
 * The printed QR poster, captured to a PNG with html-to-image. Every position comes from qrPosterLayout,
 * shared with the mobile poster.
 */
export default function FestivalLinkPoster({ name, dates, link }: { name: string; dates: string | null; link: string }) {
  const p = qrPosterLayout(name, link, dates);
  const u = p.width / 100;
  return (
    <ScheduleImagePoster model={p}>
      <div style={{ position: 'absolute', left: p.code.x * u, top: p.code.y * u }}>
        <QRCodeSVG value={link} size={p.code.size * u} level="M" fgColor={p.ink} bgColor={p.ground} marginSize={0} />
      </div>
    </ScheduleImagePoster>
  );
}
