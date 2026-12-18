import { useEffect } from 'react';
import { useUIStore } from '@festie/shared/stores/uiStore';
import type { ThemePreference } from '@festie/shared/stores/uiStore';
import { colors, colorsDaylight } from '@festie/shared/tokens';

/** Switches off every transition for the frame of a theme flip; the rule lives in base.css. */
const THEME_FLIP_CLASS = 'theme-flip';

/**
 * Paint the document in a theme. index.html runs the same logic before first
 * paint; this keeps the DOM in sync once the store changes. `stage` is the
 * default, so it carries no `data-theme` attribute.
 */
function applyTheme(theme: ThemePreference): void {
  const root = document.documentElement;
  // A flip repaints every themed color at once. Without this class each element starts its own
  // color transition, which makes the toggle tap slow on a phone. The first call after load finds the theme already painted.
  const flipping = (root.dataset.theme === 'daylight') !== (theme === 'daylight');
  if (flipping) {
    root.classList.add(THEME_FLIP_CLASS);
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove(THEME_FLIP_CLASS)));
  }
  if (theme === 'daylight') root.dataset.theme = 'daylight';
  else delete root.dataset.theme;
  root.style.colorScheme = theme === 'daylight' ? 'light' : 'dark';
  const ground = theme === 'daylight' ? colorsDaylight.bg.primary : colors.bg.primary;
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', ground));
  // iOS standalone ignores theme-color: white status text needs the dark Stage ground, so Daylight takes `default`.
  document
    .querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
    ?.setAttribute('content', theme === 'daylight' ? 'default' : 'black-translucent');
}

/** Keep the document in step with the persisted theme preference, and with the OS scheme in Match system mode. */
export function useThemeSync(): void {
  const theme = useUIStore((state) => state.theme);
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const followSystemTheme = useUIStore((state) => state.followSystemTheme);
  const applySystemScheme = useUIStore((state) => state.applySystemScheme);
  useEffect(() => {
    if (!followSystemTheme || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const sync = () => applySystemScheme(mq.matches ? 'light' : 'dark');
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [followSystemTheme, applySystemScheme]);
}
