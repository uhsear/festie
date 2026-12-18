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

// ---------------------------------------------------------------------------
// RouteErrorBoundary — functional component for TanStack Router errorComponent
// ---------------------------------------------------------------------------

interface RouteErrorBoundaryProps {
  /** `unknown`: newer router versions type a route error that way. */
  error: unknown;
  reset: () => void;
  /** Optional per-route message shown below the default description. */
  contextMessage?: string;
}

/**
 * Contextual error fallback for TanStack Router's `errorComponent` prop.
 *
 * Classifies the error (network / 404 / 5xx / generic) and shows the shared
 * ErrorState: mark, heading, one sentence and one action. Routes can pass an
 * optional `contextMessage`, shown inside the same sentence block.
 */
export default function RouteErrorBoundary({ error, reset, contextMessage }: RouteErrorBoundaryProps) {
  const navigate = useNavigate();
  const { kind, heading, description } = describeError(error);

  useEffect(() => {
    console.error('[route error]', error);
  }, [error]);

  const action =
    kind === 'update'
      ? { label: 'Reload', onClick: () => window.location.reload() }
      : kind === 'not-found'
        ? { label: COPY.notFound.cta, onClick: () => void navigate({ to: '/' }) }
        : { label: RETRY_LABEL, onClick: reset };

  return (
    <ErrorState
      heading={heading}
      description={
        <>
          {description}
          {contextMessage && <span className="block mt-1 italic">{contextMessage}</span>}
        </>
      }
      action={action}
      headingLevel={1}
    />
  );
}

/**
 * Factory that returns an `errorComponent` with a baked-in context message.
 * Use in individual route definitions:
 *
 * ```ts
 * const crewRoute = new Route({
 *   errorComponent: withContextMessage('Could not load your crew.'),
 *   ...
 * });
 * ```
 */
export function withContextMessage(contextMessage: string): (props: { error: unknown; reset: () => void }) => ReactNode {
  return function ContextualErrorBoundary({ error, reset }) {
    return <RouteErrorBoundary error={error} reset={reset} contextMessage={contextMessage} />;
  };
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
    if (this.state.error) {
      const { kind, heading, description } = describeError(this.state.error);
      return (
        <ErrorState
          heading={heading}
          description={description}
          action={
            kind === 'update'
              ? { label: 'Reload', onClick: () => window.location.reload() }
              : { label: 'Try again', onClick: () => this.setState({ error: null }) }
          }
          aria-label={heading}
        />
      );
    }
    return this.props.children;
  }
}
