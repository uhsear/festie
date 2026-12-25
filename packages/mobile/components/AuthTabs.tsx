import { useRouter } from 'expo-router';
import { AUTH_COPY } from '@festie/shared/constants';
import SegmentedControl from './SegmentedControl';

const TABS = [
  { value: 'login', label: AUTH_COPY.signIn },
  { value: 'register', label: AUTH_COPY.createAccount },
] as const;

/** The switch between sign in and create account, the same as on the web. It replaces the screen, so Back leaves both. */
export default function AuthTabs({ active }: { active: 'login' | 'register' }) {
  const router = useRouter();
  return (
    <SegmentedControl
      options={TABS}
      value={active}
      onChange={(tab) => {
        // The switch also reports a tap on the open half, and a replace by the same route empties the form.
        if (tab !== active) router.replace(tab === 'login' ? '/(auth)/login' : '/(auth)/register');
      }}
    />
  );
}
