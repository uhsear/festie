import { useCallback } from 'react';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { leaveLink } from '../lib/leaveSheet';

/**
 * Sends a link screen to a tab. `<Redirect>` replaces the link screen with a second copy of the tabs; after two
 * copies, links to a tab no longer change the tab. `leaveLink` goes back to the open tabs, or opens them on a cold start.
 */
export default function TabsRedirect({ href }: { href: Href }) {
  const router = useRouter();
  useFocusEffect(useCallback(() => leaveLink(router, href), [router, href]));
  return null;
}
