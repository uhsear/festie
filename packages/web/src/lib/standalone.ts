/** True when Festie runs as an installed app. Apart from useIOSInstall, so the push code does not load the install sheet's rules. */
export function isStandalone(): boolean {
  return (
    (typeof navigator !== 'undefined' && (navigator as unknown as { standalone?: boolean }).standalone === true) ||
    (typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches) ||
    false
  );
}
