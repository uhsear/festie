import { View } from 'react-native';
import type { CrewSectionStatus } from '@festie/shared/stores';
import { makeStyles } from '../hooks/useTokens';
import LoadErrorState from './LoadErrorState';
import { Skeleton } from './Skeleton';

interface CrewSectionPlaceholderProps {
  status: CrewSectionStatus;
  /** What is loading, lowercase and plural: "expenses", "the packing list". */
  noun: string;
  onRetry: () => void;
}

/**
 * What a crew tool shows in place of its empty state until its first load settles:
 * skeleton rows while loading, a retry block when the load failed. The caller renders
 * its real empty state only once `status` is `loaded`.
 */
export default function CrewSectionPlaceholder({ status, noun, onRetry }: CrewSectionPlaceholderProps) {
  const styles = useStyles();
  if (status === 'error') {
    return (
      <LoadErrorState
        compact
        title={`Couldn't load ${noun}`}
        message="Check your connection and try again."
        action={{ label: 'Try again', onPress: onRetry }}
      />
    );
  }
  return (
    <View style={styles.rows} accessible accessibilityRole="progressbar" accessibilityLabel={`Loading ${noun}`}>
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} height={56} card />
      ))}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  rows: { gap: t.spacing[2] },
}));
