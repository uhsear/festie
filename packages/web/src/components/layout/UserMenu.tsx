import React, { useState, useCallback } from 'react';
import { useAuthStore } from '@festie/shared';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useNavigate } from '@tanstack/react-router';
import { COPY } from '@festie/shared/constants';
import { identityLabel } from '@festie/shared/utils';
import Avatar from '../ui/Avatar';
import { createLazyMount } from '../../lib/lazyMount';
// Kept in the first script: ConfirmDialog needs it, and must not depend on another late file (see createLazyMount).
import '../../hooks/reauthPromptOpen';
import { useExit } from '../../hooks/useExit';
import { usePageBackCloses } from '../../hooks/usePageBackCloses';

const lazyContent = createLazyMount(() => import('./UserMenuContent'));
let turnOffAlerts: (() => Promise<void>) | undefined;
// The sign-out question loads when the menu opens. It waits for the code that turns the alerts off, so nothing is fetched after the yes.
const lazyConfirmDialog = createLazyMount(async () => {
  const [dialog, alerts] = await Promise.all([import('../ui/ConfirmDialog'), import('../../hooks/usePushNotifications')]);
  turnOffAlerts = alerts.unregisterPushOnSignOut;
  return dialog;
});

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
  const Content = lazyContent.useLazyMount(isOpen, () => setIsOpen(false));
  const navigate = useNavigate();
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
      await turnOffAlerts?.();
      await logout();
    } catch (e) {
      console.error('Logout failed:', e);
    }
    await navigate({ to: '/login' });
  };

  const avatarName = identityLabel(user);

  return (
    <>
      {/* Trigger: only the face. The name stands in the menu. */}
      <button
        className="profile-badge inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full transition-[background-color,scale] duration-(--duration-med) ease-(--ease-out) press-scale hover:bg-[var(--color-overlay-5)] focus-visible:outline-2 focus-visible:outline-accent-aqua max-md:[--text-sm:min(0.875rem,14px)]"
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
