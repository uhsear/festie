/* Web Push handlers. Loaded into the generated Workbox service worker via importScripts. */
self.addEventListener('push', (event) => {
  let payload = { title: 'Festie' };
  try {
    // A JSON null payload would throw on destructuring below, so keep the generic one.
    payload = event.data.json() || payload;
  } catch {
    // No payload or not JSON: show the generic notification.
  }
  const { title, body, tag, url, urgent } = payload;
  event.waitUntil(
    self.registration.showNotification(title || 'Festie', {
      body,
      tag,
      // A reminder shares its tag with the one before it; without renotify the replacement would be silent.
      renotify: !!tag,
      // An SOS or check-in nudge must stay on screen until the person reads it.
      requireInteraction: urgent === true,
      data: { url },
      icon: '/icons/icon-192.png',
      // Android Chrome masks this to a white silhouette; without it the status bar shows a generic glyph.
      badge: '/icons/badge-96.png',
      lang: 'en',
    }).then(async () => {
      // Tell open pages so they can refresh the inbox and the bell count.
      const windows = await self.clients.matchAll({ type: 'window' });
      for (const w of windows) w.postMessage({ type: 'push' });
    }),
  );
});

// Asks a page to open the url inside the running SPA. Resolves true only when the page confirms, so an older
// page that does not listen falls back to a full navigation.
function askPageToNavigate(client, href) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 1000);
    try {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        clearTimeout(timer);
        resolve(true);
      };
      client.postMessage({ type: 'navigate', href }, [channel.port2]);
    } catch {
      // The page cannot be messaged: fall back to a full navigation.
      clearTimeout(timer);
      resolve(false);
    }
  });
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data && event.notification.data.url;
  let target;
  try {
    target = new URL(url || '/', self.location.origin);
  } catch {
    target = new URL('/', self.location.origin);
  }
  // Same-origin only, so a crafted url cannot act as an open redirect.
  if (target.origin !== self.location.origin) target = new URL('/', self.location.origin);

  event.waitUntil(
    (async () => {
      // Only a controlled window can be navigated, so an uncontrolled one is left alone and the deep link opens fresh.
      const windows = await self.clients.matchAll({ type: 'window' });
      const existing =
        windows.find((w) => w.focused) || windows.find((w) => w.visibilityState === 'visible') || windows[0];
      // Prefer the SPA route change: a full load would drop unsaved in-page state such as a note being typed.
      if (existing && (await askPageToNavigate(existing, target.href))) {
        await existing.focus();
        return;
      }
      let navigated = null;
      if (existing && typeof existing.navigate === 'function') {
        try {
          navigated = await existing.navigate(target.href);
        } catch {
          // Navigation refused: fall through to openWindow.
        }
      }
      // focus() and openWindow() share one per-click allowance in Chromium, so call only one of them.
      if (navigated) await navigated.focus();
      else await self.clients.openWindow(target.href);
    })(),
  );
});
