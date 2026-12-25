import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { buildJoinUrl } from '@festie/shared/utils';
import { colors } from '@festie/shared/tokens';
import Sheet from '../ui/Sheet';

interface InviteQRDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  crewName: string;
  code: string;
}

const CODE_GROUP = 3;

/** Invite QR for friends standing next to you. The shared Sheet supplies the Close button. */
export default function InviteQRDialog({ open, onOpenChange, crewName, code }: InviteQRDialogProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={`Scan to join ${crewName}`}>
      {/* Dark on white in every theme so cameras lock on in dark mode. A camera needs the whole code at once: 8rem is the
          room of the title and the padding, so the code fits in a low window too. */}
      <div
        className="mx-auto w-full max-w-[min(400px,calc(100dvh-8rem))] shrink-0 overflow-hidden rounded bg-white"
        data-testid="invite-qr-code"
        role="img"
        aria-label={`QR code to join ${crewName}`}
      >
        <QRCodeSVG
          value={buildJoinUrl(code, window.location.origin)}
          size={380}
          level="M"
          fgColor={colors.bg.primary}
          bgColor="#FFFFFF"
          marginSize={4}
          className="block h-auto w-full"
        />
      </div>
      {/* The gap is a box, not a space, so a copied code stays valid. */}
      <p aria-hidden="true" className="text-center text-[length:var(--font-size-24)] leading-tight font-semibold text-text-primary">
        {code.slice(0, CODE_GROUP)}
        <span className="inline-block w-2.5" />
        {code.slice(CODE_GROUP)}
      </p>
      <p className="sr-only">Invite code {[...code].join(' ')}</p>
    </Sheet>
  );
}
