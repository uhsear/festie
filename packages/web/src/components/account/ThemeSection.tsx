import { useUIStore, themeModeOf } from '@festie/shared/stores/uiStore';
import { THEME_MODE_OPTIONS } from '@festie/shared/constants';
import { cn } from '@/lib/utils';
import Radio from '../ui/Radio';

export default function ThemeSection() {
  const theme = useUIStore((s) => s.theme);
  const followSystemTheme = useUIStore((s) => s.followSystemTheme);
  const setThemeMode = useUIStore((s) => s.setThemeMode);
  const mode = themeModeOf({ theme, followSystemTheme });

  return (
    <fieldset className="border-b border-border-light py-3 space-y-2">
      <legend className="px-1 text-sm font-semibold text-text-primary">Theme</legend>
      {THEME_MODE_OPTIONS.map((o) => (
        <Radio
          key={o.value}
          id={`theme-mode-${o.value}`}
          name="theme-mode"
          value={o.value}
          checked={mode === o.value}
          onChange={() => setThemeMode(o.value)}
          className={cn('items-center gap-3 rounded-xl border p-3', mode === o.value ? 'border-accent-aqua' : 'border-border-input')}
          label={<span className="font-semibold">{o.label}</span>}
          description={o.hint}
        />
      ))}
    </fieldset>
  );
}
