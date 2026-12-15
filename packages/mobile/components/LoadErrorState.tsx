import { useUIStore } from '@festie/shared/stores';
import EmptyState, { type EmptyStateProps } from './EmptyState';

const OFFLINE_MESSAGE = "You're offline. Check your connection and try again.";
const FALLBACK_MESSAGE = 'Check your connection and try again.';

/**
 * The one "couldn't load" / offline block: the shared load-error illustration over an EmptyState.
 * Pass `action` for the retry. While the app is offline the art and the fallback message say so, unless
 * the caller sets `illustration` itself. Every screen's load error goes through here so the art, spacing
 * and large-text fallback stay in one place.
 */
export default function LoadErrorState({
  illustration,
  message,
  ...props
}: Omit<EmptyStateProps, 'icon' | 'illustration'> & { illustration?: 'loadError' | 'offline' }) {
  const offline = useUIStore((s) => s.offlineMode);
  return (
    <EmptyState
      {...props}
      message={message || (offline ? OFFLINE_MESSAGE : FALLBACK_MESSAGE)}
      illustration={illustration ?? (offline ? 'offline' : 'loadError')}
    />
  );
}
