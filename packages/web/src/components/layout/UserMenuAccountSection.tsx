import { CalendarClock, Coffee, Download, LifeBuoy, LogOut, Settings, ShieldCheck, Sun } from 'lucide-react';
import { useNavigate, type NavigateOptions } from '@tanstack/react-router';
import { COPY, GUEST_LEGAL_COPY, SUPPORT_URL_PAYPAL } from '@festie/shared/constants';
import { ACCOUNT_FIRST_LOAD_COPY } from '@festie/shared/constants/accountFirstLoadCopy';
import { DATA_COPY } from '@festie/shared/constants/privacyCopy';
import { useUIStore } from '@festie/shared/stores/uiStore';
import MenuRow from '../ui/MenuRow';
import Switch from '../ui/Switch';

interface UserMenuAccountSectionProps {
  user: { isAdmin?: boolean; organizations?: ReadonlyArray<unknown> };
  onClose: () => void;
  onLogout: () => void;
  asking?: boolean;
}

export default function UserMenuAccountSection({ user, onClose, onLogout, asking }: UserMenuAccountSectionProps) {
  const navigate = useNavigate();
  const light = useUIStore((s) => s.theme === 'daylight');
  const setTheme = useUIStore((s) => s.setTheme);

  const go = (options: NavigateOptions) => () => {
    onClose();
    void navigate(options);
  };

  return (
    <section className="flex flex-col" data-testid="account-section">
      {/* Desktop hides the bottom nav, so this is the way to /account at lg+. */}
      <MenuRow icon={Settings} label="Account settings" opens onClick={go({ to: '/account' })} data-testid="user-menu-account-link" />
      {!!user.organizations?.length && (
        <MenuRow icon={CalendarClock} label="Manage your festivals" opens onClick={go({ to: '/manage' })} data-testid="user-menu-manage-link" />
      )}
      <MenuRow
        icon={Sun}
        label="Light mode"
        end={(labelId) => <Switch checked={light} onChange={(on) => setTheme(on ? 'daylight' : 'stage')} labelledBy={labelId} />}
      />
      {user.isAdmin && <MenuRow icon={ShieldCheck} label="Admin" opens onClick={go({ to: '/admin' })} />}
      <MenuRow icon={LifeBuoy} label={GUEST_LEGAL_COPY.help} opens onClick={go({ to: '/account', hash: 'help' })} />
      <MenuRow icon={Coffee} label={ACCOUNT_FIRST_LOAD_COPY.supportFestie} opens href={SUPPORT_URL_PAYPAL} />
      <MenuRow icon={Download} label={DATA_COPY.title} opens onClick={go({ to: '/account', hash: 'offline' })} />
      <MenuRow icon={LogOut} label={COPY.auth.signOut} onClick={onLogout} busy={asking} />
    </section>
  );
}
