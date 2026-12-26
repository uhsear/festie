import { Component, useEffect, type ReactNode } from 'react';
import { reportException } from '../../lib/sentry';
import { useNavigate } from '@tanstack/react-router';
import { describeError as describeErrorShared } from '@festie/shared/utils';
import { COPY } from '@festie/shared/constants';
import ErrorState from './ErrorState';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

/**
 * Classify `error` and return the copy to show for it, using the browser's online state.
 * The copy table lives in `@festie/shared/utils` so mobile says the same thing.
 */
export function describeError(error: unknown) {
  return describeErrorShared(error, { offline: navigator.onLine === false });
}

/** The button of both boundaries. A lazy part that failed offline keeps its error, so with the signal back only a reload loads it. */
function retry(error: unknown, reset: () => void) {
  if (describeError(error).kind === 'update') window.location.reload();
  else reset();
}

// ---------------------------------------------------------------------------
// RouteErrorBoundary — functional component for TanStack Router errorComponent
// ---------------------------------------------------------------------------

interface RouteErrorBoundaryProps {
  /** `unknown`: newer router versions type a route error that way. */
  error: unknown;
  reset: () => void;
}

/**
 * Contextual error fallback for TanStack Router's `errorComponent` prop.
 *
 * Classifies the error (network / 404 / 5xx / generic) and shows the shared
 * ErrorState: heading, one sentence and one action.
 */
export default function RouteErrorBoundary({ error, reset }: RouteErrorBoundaryProps) {
  const navigate = useNavigate();
  const { kind, heading, description } = describeError(error);

  useEffect(() => {
    console.error('[route error]', error);
  }, [error]);

  const action =
    kind === 'not-found'
      ? { label: COPY.notFound.cta, onClick: () => void navigate({ to: '/' }) }
      : { label: kind === 'update' ? 'Reload' : RETRY_LABEL, onClick: () => retry(error, reset) };

  return (
    <ErrorState
      heading={heading}
      description={description}
      action={action}
      headingLevel={1}
    />
  );
}

/**
 * Class-based React error boundary for wrapping route component JSX.
 * Unlike the functional RouteErrorBoundary above (which is for TanStack
 * Router's `errorComponent` prop), this catches render-time throws from
 * child components and shows an inline recovery card.
 *
 * Usage: <RenderErrorBoundary name="timeline">...</RenderErrorBoundary>
 */
export class RenderErrorBoundary extends Component<{ children: ReactNode; name: string }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[${this.props.name}] render failed:`, error, info.componentStack);
    reportException(error, { contexts: { react: { componentStack: info.componentStack } }, tags: { boundary: this.props.name } });
  }

  render() {
    const { error } = this.state;
    if (error) {
      const { kind, heading, description } = describeError(error);
      return (
        <ErrorState
          heading={heading}
          description={description}
          action={{
            label: kind === 'update' ? 'Reload' : RETRY_LABEL,
            onClick: () => retry(error, () => this.setState({ error: null })),
          }}
          aria-label={heading}
        />
      );
    }
    return this.props.children;
  }
}
