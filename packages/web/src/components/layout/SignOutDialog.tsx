import { useAuthStore } from '@festie/shared';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useNavigate } from '@tanstack/react-router';
import { COPY } from '@festie/shared/constants';
import { unregisterPushOnSignOut } from '../../hooks/usePushNotifications';
import ConfirmDialog from '../ui/ConfirmDialog';

/** The sign-out question of the account menu. Its chunk holds all a sign-out needs, so nothing is fetched after the yes. */
export default function SignOutDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate();
  const logout = useAuthStore((state) => state.logout);
  const unsent = useUIStore((state) => state.pendingSync + state.failedSync.length);

  const handleLogout = async () => {
    try {
      await unregisterPushOnSignOut();
      await logout();
    } catch (e) {
      console.error('Logout failed:', e);
    }
    await navigate({ to: '/login' });
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={COPY.auth.signOut}
      description={COPY.auth.signOutConfirm(unsent)}
      confirmLabel={COPY.auth.signOut}
      destructive
      onConfirm={handleLogout}
    />
  );
}
