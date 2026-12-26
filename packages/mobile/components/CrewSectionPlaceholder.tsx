import { View } from 'react-native';
import type { CrewSectionStatus } from '@festie/shared/stores';
import { makeStyles } from '../hooks/useTokens';
import LoadErrorState from './LoadErrorState';
import { Skeleton, SkeletonGroup } from './Skeleton';

interface CrewSectionPlaceholderProps {
  status: CrewSectionStatus;
  /** What is loading, lowercase and plural: "expenses", "the packing list". */
  noun: string;
  /** What the failed load means for the screen, when that is not only the connection. */
  message?: string;
  /** One small line under the retry button. */
  help?: string;
  /** A new load runs behind a failed one: the retry block stays and its button is busy. */
  busy?: boolean;
  onRetry: () => void;
}

/**
 * What a crew tool shows in place of its empty state until its first load settles:
 * skeleton rows while loading, a retry block when the load failed. The caller renders
 * its real empty state only once `status` is `loaded`.
 */
export default function CrewSectionPlaceholder({
  status,
  noun,
  message = 'Check your connection and try again.',
  help,
  busy,
  onRetry,
}: CrewSectionPlaceholderProps) {
  const styles = useStyles();
  if (status === 'error') {
    return (
      <LoadErrorState
        compact
        title={`Couldn't load ${noun}`}
        message={message}
        help={help}
        action={{ label: 'Try again', onPress: onRetry, loading: busy }}
      />
    );
  }
  return (
    <SkeletonGroup accessible accessibilityRole="progressbar" accessibilityLabel={`Loading ${noun}`}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={styles.row}>
          <Skeleton width={40} height={40} radius={20} />
          <View style={styles.words}>
            <Skeleton width="46%" height={16} />
            <Skeleton width="64%" height={14} />
          </View>
        </View>
      ))}
    </SkeletonGroup>
  );
}

const useStyles = makeStyles((t) => ({
  // The size of a Row, so little moves when the list comes.
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: t.spacing[3] },
  words: { flex: 1, gap: t.spacing[1] },
}));
