import React, { useState, useCallback } from 'react';
import { useAuthStore } from '@festie/shared';
import { useNavigate } from '@tanstack/react-router';
import { identityLabel } from '@festie/shared/utils';
import Avatar from '../ui/Avatar';
import { createLazyMount } from '../../lib/lazyMount';
import { unregisterPushOnSignOut } from '../../hooks/usePushNotifications';
import { useExit } from '../../hooks/useExit';
import { usePageBackCloses } from '../../hooks/usePageBackCloses';

const lazyContent = createLazyMount(() => import('./UserMenuContent'));
// The sign-out confirmation is the only user of the dialog shell on first paint, so load it when the menu opens.
const lazySignOutDialog = createLazyMount(() => import('./SignOutDialog'));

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
  const SignOutDialog = lazySignOutDialog.useLazyMount(confirmSignOut, () => setConfirmSignOut(false));

  const logout = useAuthStore((state) => state.logout);

  // The menu stays open while the sign-out question looks for a check-in timer, so closing it takes the question back.
  const close = useCallback(() => {
    setIsOpen(false);
    setConfirmSignOut(false);
  }, []);
  usePageBackCloses(close);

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
      {/* Trigger: only the face. The name stands in the menu. */}
      <button
        className="profile-badge inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full transition-[background-color,scale] duration-(--duration-med) ease-(--ease-out) press-scale hover:bg-[var(--color-overlay-5)] focus-visible:outline-2 focus-visible:outline-accent-aqua max-md:[--text-sm:min(0.875rem,14px)]"
        type="button"
        onPointerDown={lazyContent.prefetch}
        onFocus={lazyContent.prefetch}
        onClick={() => {
          lazySignOutDialog.prefetch();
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
          onLogout={() => setConfirmSignOut(true)}
          asking={confirmSignOut}
        />
      )}

      {SignOutDialog && (
        <SignOutDialog open={confirmSignOut} onOpenChange={setConfirmSignOut} onSignOut={handleLogout} onReady={() => setIsOpen(false)} />
      )}
    </>
  );
}
