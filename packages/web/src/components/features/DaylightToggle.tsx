import { Moon, Sun } from 'lucide-react';
import { useUIStore } from '@festie/shared/stores/uiStore';
import IconButton from '../ui/IconButton';

/** One-tap Light (stored as 'daylight') theme toggle in a guest's header. A member has the switch in the account menu. */
export default function DaylightToggle() {
  const theme = useUIStore((s) => s.theme);
  const setTheme = useUIStore((s) => s.setTheme);
  const on = theme === 'daylight';

  return (
    <IconButton
      label="Light mode"
      aria-pressed={on}
      data-testid="daylight-toggle"
      className="rounded-full"
      icon={on ? <Moon className="w-5 h-5" aria-hidden="true" /> : <Sun className="w-5 h-5" aria-hidden="true" />}
      onClick={() => setTheme(on ? 'stage' : 'daylight')}
    />
  );
}
