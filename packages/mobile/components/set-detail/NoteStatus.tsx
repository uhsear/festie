import { View, Text, TouchableOpacity } from 'react-native';
import { QUEUED_WRITE_MESSAGE } from '@festie/shared/utils';
import type { NoteSaveStatus } from '@festie/shared/hooks';
import { useStyles } from './styles';

/** Save-state line under a note input. Renders nothing while idle. */
export default function NoteStatus({ status, onRetry }: { status: NoteSaveStatus; onRetry: () => void }) {
  const styles = useStyles();
  if (status === 'idle') return null;
  if (status === 'failed') {
    return (
      <View style={styles.statusRow} accessibilityLiveRegion="polite">
        <Text style={styles.statusWarn}>Not saved.</Text>
        <TouchableOpacity
          style={styles.statusAction}
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel="Retry saving note"
        >
          <Text style={styles.statusActionText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }
  const text = status === 'saving' ? 'Saving…' : status === 'queued' ? QUEUED_WRITE_MESSAGE : 'Saved';
  return (
    <Text style={styles.statusText} accessibilityLiveRegion="polite">
      {text}
    </Text>
  );
}
