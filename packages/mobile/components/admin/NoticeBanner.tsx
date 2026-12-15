import { useEffect } from 'react';
import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AppPressable from '../AppPressable';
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
    <View style={[styles.banner, error ? styles.bannerError : styles.bannerOk]}>
      <Text
        style={[styles.text, error && styles.textError]}
        accessibilityLiveRegion="polite"
        accessibilityRole={error ? 'alert' : undefined}
      >
        {notice.text}
      </Text>
      {onDismiss ? (
        <AppPressable
          style={styles.close}
          onPress={onDismiss}
          activeOpacity={0.7}
          borderless
          accessibilityRole="button"
          accessibilityLabel="Dismiss notice"
        >
          <Ionicons name="close" size={t.iconSize.md} color={t.colors.text.secondary} />
        </AppPressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  banner: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    marginTop: t.spacing[2],
    marginBottom: t.spacing[2],
    paddingLeft: t.spacing[4],
    paddingRight: t.spacing[2],
    paddingVertical: t.spacing[1],
    minHeight: 44,
    borderRadius: t.radii.default,
    borderWidth: 1,
    backgroundColor: t.colors.bg.secondary,
  },
  bannerOk: { borderColor: t.colors.accent.aqua },
  bannerError: { borderColor: t.colors.accent.coral },
  text: { ...typeStyle('body'), color: t.colors.text.primary, flex: 1, paddingVertical: t.spacing[2] },
  textError: { color: t.colors.text.danger },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
}));
