import { useEffect, useState } from 'react';

/**
 * Captures the browser's `beforeinstallprompt` event on window so any install
 * button can trigger it, and mirrors availability in state. Returns the flag
 * and `promptInstall`, which shows the prompt once and resolves to the user's
 * choice, or null when there was no prompt or it failed. `onCapture` should be
 * a stable function; it runs each time a prompt is captured.
 */
export function useInstallPrompt(onCapture?: () => void) {
  const [available, setAvailable] = useState(() => Boolean(window.__festieInstallPrompt));

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      window.__festieInstallPrompt = e as BeforeInstallPromptEvent;
      setAvailable(true);
      onCapture?.();
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, [onCapture]);

  const promptInstall = async (): Promise<'accepted' | 'dismissed' | null> => {
    const evt = window.__festieInstallPrompt;
    let outcome: 'accepted' | 'dismissed' | null = null;
    if (evt) {
      try {
        await evt.prompt();
        outcome = (await evt.userChoice).outcome;
      } catch {
        // Prompt already used or blocked: the browser offers no second prompt.
      }
      window.__festieInstallPrompt = null; // eslint-disable-line require-atomic-updates -- module-level flag, not a real race
    }
    // Also without a prompt: another button may have used it while this one stayed on screen.
    setAvailable(false);
    return outcome;
  };

  return [available, promptInstall] as const;
}
