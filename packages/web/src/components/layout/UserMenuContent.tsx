import type { UserMenuProps } from './UserMenu';
import UserMenuPanel from './UserMenuPanel';
import UserMenuProfileCard from './UserMenuProfileCard';
import UserMenuAccountSection from './UserMenuAccountSection';

interface UserMenuContentProps extends UserMenuProps {
  open: boolean;
  onClose: () => void;
  onLogout: () => void;
  /** The sign-out question is on its way. */
  asking: boolean;
}

/** The opened account menu. Its own chunk: every page shows the badge, few visits open the menu. */
export default function UserMenuContent({ user, open, onClose, onLogout, asking }: UserMenuContentProps) {
  return (
    <UserMenuPanel open={open} ariaLabel="User menu" onClose={onClose}>
      <UserMenuProfileCard user={user} />
      <UserMenuAccountSection user={user} onClose={onClose} onLogout={onLogout} asking={asking} />
    </UserMenuPanel>
  );
}
