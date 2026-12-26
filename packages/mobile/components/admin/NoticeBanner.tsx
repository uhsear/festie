import { useEffect } from 'react';
import { Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AppPressable from '../AppPressable';
import Notice, { closeSign } from '../Notice';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';

/**
 * Result banner above an admin list. A success notice clears itself after
 * NOTICE_AUTO_DISMISS_MS; an error stays until the admin closes it. The banner is
 * centred and capped at 600 like the scroll column under it. `notice` should be a
 * fresh object per notice so the same text twice restarts the timer.
 */
export interface NoticeBannerProps {
  notice: { text: string; error?: boolean };
  /** When set, a Dismiss button shows and a success notice calls it after the timeout. */
  onDismiss?: () => void;
}

export const NOTICE_AUTO_DISMISS_MS = 6000;

export default function NoticeBanner({ notice, onDismiss }: NoticeBannerProps) {
  const t = useTokens();
  const styles = useStyles();
  const error = !!notice.error;

  useEffect(() => {
    if (error || !onDismiss) return;
    const timer = setTimeout(onDismiss, NOTICE_AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [notice, error, onDismiss]);

  return (
    <Notice
      style={styles.banner}
      tone={error ? 'failed' : 'done'}
      sign={(size, color) => (
        <Ionicons name={error ? 'alert-circle-outline' : 'checkmark-circle-outline'} size={size} color={color} />
      )}
      action={
        onDismiss ? (
          <AppPressable
            style={styles.close}
            onPress={onDismiss}
            activeOpacity={0.7}
            borderless
            accessibilityRole="button"
            accessibilityLabel="Dismiss notice"
          >
            {closeSign(t.iconSize.md, t.colors.text.secondary)}
          </AppPressable>
        ) : null
      }
    >
      <Text
        style={styles.text}
        accessibilityLiveRegion="polite"
        accessibilityRole={error ? 'alert' : undefined}
      >
        {notice.text}
      </Text>
    </Notice>
  );
}

const useStyles = makeStyles((t) => ({
  banner: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    marginTop: t.spacing[2],
    marginBottom: t.spacing[2],
  },
  text: { ...typeStyle('label', 600), color: t.colors.text.primary },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
}));
