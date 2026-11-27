import { useEffect, useRef, useState } from 'react';
import { MoreVertical } from 'lucide-react';
import { MODERATION_COPY } from '@festie/shared/constants';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { blockUser, unblockUser } from '@festie/shared/services/moderation';
import { useModerationStore } from '@festie/shared/stores/moderationStore';
import { useToast } from '../../lib/toastContext';
import ConfirmDialog from '../ui/ConfirmDialog';
import IconButton from '../ui/IconButton';
import ReportMemberDialog from './ReportMemberDialog';

interface Props {
  crewId: string;
  userId: string;
  displayName: string;
}

const itemClass =
  'w-full text-left min-h-11 px-3 text-sm text-text-primary hover:bg-bg-card focus-visible:outline-2 focus-visible:outline-accent-aqua';

/** Report and block controls for another member's row. The caller must not render it for the signed-in user. */
export default function MemberSafetyMenu({ crewId, userId, displayName }: Props) {
  const { toast, toastError } = useToast();
  const blocked = useModerationStore((s) => s.blockedUserIds.includes(userId));
  const [menuOpen, setMenuOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [confirmingBlock, setConfirmingBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [menuOpen]);

  const setBlocked = async (block: boolean) => {
    setBusy(true);
    try {
      await (block ? blockUser(userId, crewId) : unblockUser(userId, crewId));
      toast(block ? MODERATION_COPY.blockDone : MODERATION_COPY.unblockDone, 'success');
      setConfirmingBlock(false);
    } catch (err) {
      toastError(err, mapErrorToUserMessage(err, block ? MODERATION_COPY.blockFailed : MODERATION_COPY.unblockFailed));
    } finally {
      setBusy(false);
    }
  };

  const label = `${MODERATION_COPY.menuLabel}: ${displayName}`;
  return (
    <div ref={wrapRef} className="relative flex items-center gap-1.5">
      {blocked && <span className="text-xs text-text-secondary">{MODERATION_COPY.blockedBadge}</span>}
      <IconButton
        label={label}
        icon={<MoreVertical className="w-5 h-5" aria-hidden="true" />}
        aria-expanded={menuOpen}
        aria-haspopup="true"
        onClick={() => setMenuOpen((o) => !o)}
      />
      {menuOpen && (
        <div
          role="group"
          aria-label={label}
          className="absolute right-0 top-full z-10 mt-1 min-w-36 rounded-md border border-border-light bg-bg-secondary shadow-2xl py-1"
        >
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              setMenuOpen(false);
              setReporting(true);
            }}
          >
            {MODERATION_COPY.reportAction}
          </button>
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              setMenuOpen(false);
              if (blocked) void setBlocked(false);
              else setConfirmingBlock(true);
            }}
          >
            {blocked ? MODERATION_COPY.unblockAction : MODERATION_COPY.blockAction}
          </button>
        </div>
      )}
      <ReportMemberDialog
        open={reporting}
        onOpenChange={setReporting}
        crewId={crewId}
        userId={userId}
        displayName={displayName}
      />
      <ConfirmDialog
        open={confirmingBlock}
        onOpenChange={setConfirmingBlock}
        title={MODERATION_COPY.blockTitle}
        description={MODERATION_COPY.blockBody}
        confirmLabel={MODERATION_COPY.blockConfirm}
        destructive
        busy={busy}
        onConfirm={() => setBlocked(true)}
      />
    </div>
  );
}
