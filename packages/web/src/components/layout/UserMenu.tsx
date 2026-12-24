import React, { useState, useCallback } from 'react';
import { useAuthStore } from '@festie/shared';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useNavigate } from '@tanstack/react-router';
import { COPY } from '@festie/shared/constants';
import { identityLabel } from '@festie/shared/utils';
import Avatar from '../ui/Avatar';
import { createLazyMount } from '../../lib/lazyMount';
import { unregisterPushOnSignOut } from '../../hooks/usePushNotifications';
import { useExit } from '../../hooks/useExit';
import { usePageBackCloses } from '../../hooks/usePageBackCloses';

const lazyContent = createLazyMount(() => import('./UserMenuContent'));
// The sign-out confirmation is the only user of the dialog shell on first paint, so load it when the menu opens.
const lazyConfirmDialog = createLazyMount(() => import('../ui/ConfirmDialog'));

export interface UserMenuProps {
  user: {
    id: string;
    username: string;
    email?: string;
    emailVerified?: boolean;
    name?: string;
    avatarUrl?: string;
    isAdmin?: boolean;
    organizations?: ReadonlyArray<unknown>;
  };
}

export default function UserMenu({ user }: UserMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const menu = useExit(isOpen);
  const navigate = useNavigate();
  const Content = lazyContent.useLazyMount(isOpen, () => setIsOpen(false));
  const ConfirmDialog = lazyConfirmDialog.useLazyMount(confirmSignOut, () => setConfirmSignOut(false));

  const logout = useAuthStore((state) => state.logout);
  const unsent = useUIStore((state) => state.pendingSync + state.failedSync.length);

  const close = useCallback(() => setIsOpen(false), []);
  usePageBackCloses(() => {
    close();
    setConfirmSignOut(false);
  });

  const handleLogout = async () => {
    try {
      await unregisterPushOnSignOut();
      await logout();
    } catch (e) {
      console.error('Logout failed:', e);
    }
    await navigate({ to: '/login' });
  };

  const avatarName = identityLabel(user);

  return (
    <>
      {/* Trigger -- profile badge in the header */}
      <button
        className="profile-badge flex items-center gap-[var(--space-5)] px-3 py-2 bg-bg-card backdrop-blur-[8px] border border-border-light rounded-3xl text-[length:var(--font-size-14)] font-semibold cursor-pointer text-text-primary text-left min-h-11 transition-[border-color,box-shadow,background,scale] duration-(--duration-med) ease-out press-scale hover:border-[var(--color-aqua-a4)] hover:shadow-[0_0_20px_var(--color-aqua-a12),0_4px_12px_var(--color-shade-7)] hover:bg-[var(--color-overlay-3)] max-md:py-[3px] max-md:px-1.5 max-md:pr-[3px] max-md:gap-[5px] max-md:shrink-0 max-sm:w-11 max-sm:h-11 max-sm:min-w-11 max-sm:p-[7px] max-sm:justify-center max-sm:gap-0 max-md:[--text-sm:min(0.875rem,14px)]"
        type="button"
        onPointerDown={lazyContent.prefetch}
        onFocus={lazyContent.prefetch}
        onClick={() => {
          lazyConfirmDialog.prefetch();
          setIsOpen((prev) => !prev);
        }}
        aria-expanded={isOpen ? 'true' : 'false'}
        aria-haspopup="dialog"
        aria-label="Open user menu"
        data-testid="profile-badge"
      >
        <Avatar name={avatarName} image={user.avatarUrl} size="sm" />
      </button>

      {/* Dropdown panel */}
      {menu.mounted && Content && (
        <Content
          user={user}
          open={isOpen}
          onClose={close}
          onLogout={() => {
            close();
            setConfirmSignOut(true);
          }}
        />
      )}

      {ConfirmDialog && (
        <ConfirmDialog
          open={confirmSignOut}
          onOpenChange={setConfirmSignOut}
          title={COPY.auth.signOut}
          description={COPY.auth.signOutConfirm(unsent)}
          confirmLabel={COPY.auth.signOut}
          destructive
          onConfirm={handleLogout}
        />
      )}
    </>
  );
}
