import { useUIStore } from '@festie/shared/stores';
import LoadErrorState from '../LoadErrorState';
import LoadingState from '../LoadingState';

type CrewStatusBodyProps =
  | { status: 'joining' }
  | {
      status: 'loading' | 'error' | 'joining';
      /** Why the crew load failed; null falls back to a generic line. */
      error: string | null;
      retry: () => void;
    };

/** What a phone screen shows while the crew is loading, failed to load or waits to be joined. No header or wrapper. */
export default function CrewStatusBody(props: CrewStatusBodyProps) {
  const offlineMode = useUIStore((s) => s.offlineMode);
  if (props.status === 'joining') {
    return (
      <LoadErrorState
        illustration="offline"
        title="Joining when you're back online"
        message="Your join is saved on this device. The crew opens once you reconnect."
      />
    );
  }
  if (props.status === 'loading') return <LoadingState label="Loading your crew…" />;
  const { error, retry } = props;
  return (
    <LoadErrorState
      illustration={offlineMode ? 'offline' : 'loadError'}
      title="Couldn't load your crew"
      message={
        offlineMode ? "You're offline. Check your connection and try again." : (error ?? 'Check your connection, then try again.')
      }
      action={{ label: 'Try again', onPress: retry }}
    />
  );
}
