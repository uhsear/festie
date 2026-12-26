// The checks about this browser. Apart from useIOSInstall, so the push code and the Account page do not load the install sheet's rules.

export function isIOSSafari(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  const isIOS =
    /iPhone|iPad|iPod/i.test(ua) ||
    // iPadOS reports Mac but has touch
    (/Mac/.test(ua) && 'ontouchend' in document);
  if (!isIOS) return false;
  // Filter in-app browsers that can't install PWAs
  const inAppBrowser = /(FBAN|FBAV|Instagram|Line|Twitter|TikTok|Pinterest|Snapchat)/i.test(ua);
  if (inAppBrowser) return false;
  // Filter non-Safari iOS browsers (Chrome, Firefox on iOS can't install PWAs either)
  if (/CriOS|FxiOS|OPiOS|EdgiOS/i.test(ua)) return false;
  return true;
}

/** True when Festie runs as an installed app. */
export function isStandalone(): boolean {
  return (
    (typeof navigator !== 'undefined' && (navigator as unknown as { standalone?: boolean }).standalone === true) ||
    (typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches) ||
    false
  );
}
