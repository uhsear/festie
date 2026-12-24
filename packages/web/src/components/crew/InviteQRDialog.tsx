import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { buildJoinUrl } from '@festie/shared/utils';
import { colors } from '@festie/shared/tokens';
import Dialog from '../ui/Dialog';

interface InviteQRDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  crewName: string;
  code: string;
}

/** Invite QR for friends standing next to you. The shared Dialog shell supplies the Close button. */
export default function InviteQRDialog({ open, onOpenChange, crewName, code }: InviteQRDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={`Scan to join ${crewName}`}>
      {/* Stage aqua in both themes (the Daylight aqua is a dark green), reaching the dialog's edges. */}
      <div
        className="-mx-5 -mb-5 rounded-b-2xl p-4"
        style={{ backgroundColor: colors.accent.aqua, color: colors.bg.primary }}
      >
        {/* Dark on light in every theme so cameras lock on in dark mode. */}
        <div
          className="overflow-hidden rounded-2xl bg-white"
          data-testid="invite-qr-code"
          role="img"
          aria-label={`QR code to join ${crewName}`}
        >
          <QRCodeSVG
            value={buildJoinUrl(code, window.location.origin)}
            size={352}
            level="M"
            fgColor={colors.bg.primary}
            bgColor="#FFFFFF"
            marginSize={4}
            className="block h-auto w-full"
          />
        </div>
        <p className="mt-3 text-center font-mono text-xl font-bold tracking-widest">{code}</p>
      </div>
    </Dialog>
  );
}
