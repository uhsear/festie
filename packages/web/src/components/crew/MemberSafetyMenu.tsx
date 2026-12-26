import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical } from 'lucide-react';
import { MODERATION_COPY } from '@festie/shared/constants';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { blockUser, unblockUser } from '@festie/shared/services/moderation';
import { useModerationStore } from '@festie/shared/stores/moderationStore';
import { useExit } from '../../hooks/useExit';
import { useToast } from '../../lib/toastContext';
import ConfirmDialog from '../ui/ConfirmDialog';
import IconButton from '../ui/IconButton';
import { createLazyMount } from '../../lib/lazyMount';

// Loads when a menu opens, not with every crew page. The shared form comes first (see createLazyMount).
const lazyReportMember = createLazyMount(async () => {
  await import('../features/ReportDialog');
  return import('./ReportMemberDialog');
});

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
  const menu = useExit(menuOpen);
  const [reporting, setReporting] = useState(false);
  const ReportMemberDialog = lazyReportMember.useLazyMount(reporting, () => setReporting(false));
  const [confirmingBlock, setConfirmingBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const focusTrigger = () => wrapRef.current?.querySelector<HTMLElement>('button')?.focus();

  useEffect(() => {
    if (!menuOpen) return;
    const close = () => setMenuOpen(false);
    panelRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      close();
      focusTrigger();
    };
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!wrapRef.current?.contains(target) && !panelRef.current?.contains(target)) close();
    };
    // The panel is fixed where the trigger was, so once that moves it goes at once, with no exit.
    const dismiss = () => {
      close();
      setAnchor(null);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', dismiss);
    // Close only when the trigger moved: a scroll that leaves it in place (screen reader, inner scroll) keeps the menu.
    const startTop = wrapRef.current?.getBoundingClientRect().top;
    const onScroll = () => {
      if (wrapRef.current?.getBoundingClientRect().top !== startTop) dismiss();
    };
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [menuOpen]);

  const toggleMenu = () => {
    if (!menuOpen && wrapRef.current) {
      lazyReportMember.prefetch();
      const rect = wrapRef.current.getBoundingClientRect();
      setAnchor({ top: rect.bottom + 4, right: window.innerWidth - rect.right });
    }
    setMenuOpen((o) => !o);
  };

  // Arrow keys, Home and End move between items; Tab leaves the menu and closes it.
  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      setMenuOpen(false);
      return;
    }
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    const at = items.indexOf(document.activeElement as HTMLElement);
    const target =
      e.key === 'ArrowDown' ? (at + 1) % items.length
      : e.key === 'ArrowUp' ? (at - 1 + items.length) % items.length
      : e.key === 'Home' ? 0
      : e.key === 'End' ? items.length - 1
      : -1;
    if (target < 0) return;
    e.preventDefault();
    items[target]?.focus();
  };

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
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? panelId : undefined}
        onClick={toggleMenu}
      />
      {menu.mounted && anchor && createPortal(
        // Portal to <body>: the tab panel keeps a transform from its entrance animation, so a fixed menu inside it
        // would be placed from the panel's corner, not the window's.
        <div
          ref={panelRef}
          id={panelId}
          role="menu"
          tabIndex={-1}
          aria-label={label}
          onKeyDown={onMenuKeyDown}
          // Under the button, or as low as the window has room: two rows of 2.75rem, the padding and a small gap. In rem,
          // as the rows are, so it holds at large text.
          style={{ top: `min(${anchor.top}px, 100dvh - 6.5rem)`, right: anchor.right }}
          data-state={menu.state}
          inert={!menuOpen}
          aria-hidden={!menuOpen || undefined}
          className="menu-pop origin-top-right fixed z-(--z-dropdown) min-w-36 rounded-md border border-border-light bg-bg-secondary shadow-2xl py-1"
        >
          <button
            type="button"
            role="menuitem"
            className={itemClass}
            onClick={() => {
              setMenuOpen(false);
              // The leaving item is still mounted: move focus first, so the dialog hands it back to the trigger.
              focusTrigger();
              setReporting(true);
            }}
          >
            {MODERATION_COPY.reportAction}
          </button>
          <button
            type="button"
            role="menuitem"
            className={itemClass}
            onClick={() => {
              setMenuOpen(false);
              focusTrigger();
              if (blocked) void setBlocked(false);
              else setConfirmingBlock(true);
            }}
          >
            {blocked ? MODERATION_COPY.unblockAction : MODERATION_COPY.blockAction}
          </button>
        </div>,
        document.body,
      )}
      {ReportMemberDialog && (
        <ReportMemberDialog
          open={reporting}
          onOpenChange={setReporting}
          crewId={crewId}
          userId={userId}
          displayName={displayName}
        />
      )}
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
