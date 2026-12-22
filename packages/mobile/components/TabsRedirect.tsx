import { useCallback } from 'react';
import { useFocusEffect, useRouter, type Href } from 'expo-router';

/**
 * Sends a link screen to a tab. `<Redirect>` replaces the link screen with a second copy of the tabs; after two
 * copies, links to a tab no longer change the tab. `dismissTo` goes back to the open tabs, or opens them on a cold start.
 */
export default function TabsRedirect({ href }: { href: Href }) {
  const router = useRouter();
  useFocusEffect(useCallback(() => router.dismissTo(href), [router, href]));
  return null;
}
