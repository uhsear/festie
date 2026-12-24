import React, { useState, useRef, useEffect, useCallback, lazy, Suspense } from 'react';
import { Check, Key, Lock, QrCode, RefreshCw, Share2 } from 'lucide-react';
import { useCrewStore } from '@festie/shared/stores';
import { COPY } from '@festie/shared/constants';
import { buildJoinUrl, crewCopy, formatInviteExpiry, inviteShareMessage } from '@festie/shared/utils';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import Switch from '../ui/Switch';
import { useHaptics } from '../../hooks/useHaptics';
import { shareOrCopy } from '../../lib/share';
import { useToast } from '../../lib/toastContext';

// Lazy: keeps qrcode.react out of the crew route chunk until someone opens the QR.
const InviteQRDialog = lazy(() => import('./InviteQRDialog'));

interface CrewInviteBarProps {
  inviteCode: string;
  crewId: string;
  crewName: string;
  isOwner: boolean;
  /** ISO timestamp from the crew's `inviteExpiresAt`; omitted when the invite does not expire. */
  expiresAt?: string | null;
  memberCount?: number;
  maxMembers?: number | null;
}

export default function CrewInviteBar({ inviteCode, crewId, crewName, isOwner, expiresAt, memberCount, maxMembers }: CrewInviteBarProps) {
  const { toast, toastError } = useToast();
  const regenerateInvite = useCrewStore((s) => s.regenerateInvite);
  const setCrewLocked = useCrewStore((s) => s.setCrewLocked);
  const { select, error: errorBuzz } = useHaptics();
  const inviteLocked = useCrewStore((s) => s.activeCrew?.id === crewId && !!s.activeCrew.inviteLocked);
  const [copiedCode, setCopiedCode] = useState(false);
  const [regenBusy, setRegenBusy] = useState(false);
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const showCopied = useCallback(() => {
    setCopiedCode(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedCode(false), 2000);
  }, []);

  // Clipboard blocked or missing. prompt() is suppressed in many webviews, so show the link in a toast.
  const showCopyFailed = useCallback(
    (url: string) => toast(`Couldn't copy the link. Share it by hand: ${url}`, 'error', 10000),
    [toast],
  );

  const handleCopy = useCallback(async () => {
    const url = buildJoinUrl(inviteCode, window.location.origin);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      showCopyFailed(url);
      return;
    }
    showCopied();
  }, [inviteCode, showCopied, showCopyFailed]);

  const handleShare = useCallback(async () => {
    const url = buildJoinUrl(inviteCode, window.location.origin);
    const result = await shareOrCopy({ text: inviteShareMessage(crewName), url }, url);
    if (result === 'copied') showCopied();
    if (result === 'failed') showCopyFailed(url);
  }, [inviteCode, crewName, showCopied, showCopyFailed]);

  const expiry = formatInviteExpiry(expiresAt);
  const expiryText = expiry === 'Expired' && !isOwner ? 'Expired. Ask the crew owner for a new link.' : expiry;
  const full = memberCount != null && !!maxMembers && memberCount >= maxMembers;
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleRegenerate = useCallback(async () => {
    if (regenBusy) return;
    setRegenBusy(true);
    try {
      await regenerateInvite(crewId);
      toast(crewCopy.inviteRegenerated, 'success');
      setConfirmRegen(false);
    } catch (e) {
      toastError(e, "Couldn't regenerate the invite code. Try again.");
    } finally {
      setRegenBusy(false);
    }
  }, [crewId, regenBusy, regenerateInvite, toast, toastError]);

  const handleLockChange = useCallback(
    async (next: boolean) => {
      select();
      try {
        await setCrewLocked(crewId, next);
        toast(next ? COPY.crewLock.locked : COPY.crewLock.unlocked, 'success');
      } catch (e) {
        errorBuzz();
        toastError(e, COPY.crewLock.failed);
      }
    },
    [crewId, errorBuzz, select, setCrewLocked, toast, toastError],
  );

  return (
    <div className="py-1.5 px-2 rounded-lg bg-bg-card border border-border space-y-1.5">
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
      <Key className="w-4 h-4 text-text-muted flex-shrink-0" aria-hidden="true" />
      <span className="text-xs text-text-secondary shrink-0">
        Invite: <span className="text-text-primary font-mono">{inviteCode}</span>
      </span>
      {expiryText && <span className="text-xs text-text-muted whitespace-nowrap">{expiryText}</span>}
      <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
        {isOwner && (
          <Button
            variant="secondary"
            onClick={() => setConfirmRegen(true)}
            isLoading={regenBusy}
            aria-label="Regenerate invite code"
            className="!py-1 !px-2.5 min-w-11 text-xs"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
          </Button>
        )}
        {canNativeShare && (
          <Button
            variant="secondary"
            onClick={handleShare}
            aria-label="Share invite link"
            className="!py-1 !px-2.5 min-w-11 text-xs"
          >
            <Share2 className="w-4 h-4" aria-hidden="true" />
          </Button>
        )}
        <Button
          variant="secondary"
          onClick={() => setQrOpen(true)}
          aria-label="Show QR code"
          className="!py-1 !px-2.5 min-w-11 text-xs"
        >
          <QrCode className="w-4 h-4" aria-hidden="true" />
        </Button>
        <Button
          variant={copiedCode ? 'primary' : 'secondary'}
          onClick={handleCopy}
          className={`!py-1 !px-2.5 text-xs ${copiedCode ? 'animate-[crew-copy-pulse_var(--duration-slow)_var(--ease-out)] motion-reduce:!animate-none' : ''}`}
        >
          {copiedCode ? <><Check className="w-4 h-4" aria-hidden="true" /> Copied</> : 'Copy link'}
        </Button>
      </div>
    </div>
      {isOwner && (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <span className="text-xs text-text-primary">
              {COPY.crewLock.label}
            </span>
            <p className="text-xs text-text-muted">{inviteLocked ? COPY.crewLock.hintOn : COPY.crewLock.hintOff}</p>
          </div>
          <Switch
            // A save still in flight for one crew must not move the next crew's knob.
            key={crewId}
            checked={inviteLocked}
            onChange={handleLockChange}
            label={COPY.crewLock.label}
            data-testid="crew-lock-switch"
          />
        </div>
      )}
      {full && <p className="text-xs text-text-secondary">{crewCopy.inviteCrewFull(isOwner)}</p>}
      <div role="status">
        {copiedCode && <span className="sr-only">Invite link copied</span>}
        {inviteLocked && !isOwner && (
          <p className="text-xs text-text-secondary inline-flex items-center gap-1">
            <Lock className="w-4 h-4" aria-hidden="true" />
            {COPY.crewLock.lockedLine}
          </p>
        )}
      </div>
      {qrOpen && (
        <Suspense fallback={null}>
          <InviteQRDialog open={qrOpen} onOpenChange={setQrOpen} crewName={crewName} code={inviteCode} />
        </Suspense>
      )}
      <ConfirmDialog
        open={confirmRegen}
        onOpenChange={setConfirmRegen}
        title="Regenerate invite code?"
        description="The current code stops working. Anyone with the old link will need the new one."
        confirmLabel="Regenerate"
        destructive
        busy={regenBusy}
        onConfirm={handleRegenerate}
      />
    </div>
  );
}
