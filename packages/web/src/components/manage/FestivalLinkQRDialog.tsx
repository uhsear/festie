import React, { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import { ORGANIZER_COPY as COPY } from '@festie/shared/constants/organizerCopy';
import { colors } from '@festie/shared/tokens';
import { qrPosterLayout } from '@festie/shared/utils/qrPoster';
import { captureAndShareImage } from '../../lib/shareImage';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import FestivalLinkPoster from './FestivalLinkPoster';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  festivalName: string;
  /** The festival's date range for the poster, or null while no day has a date. */
  dates?: string | null;
  /** The public festival link. */
  link: string;
}

/** The public festival link as a QR code, for a poster or a screen. Dark on light in every theme so cameras lock on. */
export default function FestivalLinkQRDialog({ open, onOpenChange, festivalName, dates = null, link }: Props) {
  const posterRef = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const savePoster = async () => {
    // The poster exists only while saving; flushSync puts it in the DOM before the capture reads the ref.
    flushSync(() => {
      setSaving(true);
      setFailed(false);
    });
    try {
      const { width, height, ground } = qrPosterLayout(festivalName, link);
      await captureAndShareImage(posterRef.current!, {
        width,
        height,
        backgroundColor: ground,
        filename: `festie-${link.split('/').pop()}-poster.png`,
        title: festivalName,
      });
    } catch (err) {
      console.warn('festival poster: capture failed', err);
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={`QR code for ${festivalName}`}>
      <div className="flex flex-col items-center gap-3">
        <div className="w-full max-w-[320px] overflow-hidden rounded-2xl bg-white" data-testid="festival-link-qr" role="img" aria-label={`QR code for ${link}`}>
          <QRCodeSVG value={link} size={320} level="M" fgColor={colors.bg.primary} bgColor="#FFFFFF" marginSize={4} className="block h-auto w-full" />
        </div>
        <p className="text-sm text-text-secondary text-center">Point a phone camera at the code to open the festival.</p>
        <p className="break-all text-center text-xs text-text-muted">{link}</p>
        <Button type="button" fullWidth isLoading={saving} loadingLabel={COPY.posterSaving} onClick={() => void savePoster()}>
          {COPY.posterSave}
        </Button>
        {failed && <p role="alert" className="text-center text-sm text-accent-coral">{COPY.posterFailed}</p>}
      </div>
      {saving && (
        <div className="h-0 w-0 overflow-hidden" aria-hidden="true">
          <div ref={posterRef} style={{ width: 'max-content' }}>
            <FestivalLinkPoster name={festivalName} dates={dates} link={link} />
          </div>
        </div>
      )}
    </Dialog>
  );
}
