import EmptyState, { type EmptyStateProps } from './EmptyState';

/**
 * The one "couldn't load" / offline block: the shared load-error illustration over an EmptyState.
 * Pass `action` for the retry, and `illustration="offline"` when the cause is a missing connection.
 * Every screen's load error goes through here so the art, spacing and large-text fallback stay in one place.
 */
export default function LoadErrorState({
  illustration = 'loadError',
  ...props
}: Omit<EmptyStateProps, 'icon' | 'illustration'> & { illustration?: 'loadError' | 'offline' }) {
  return <EmptyState {...props} illustration={illustration} />;
}
