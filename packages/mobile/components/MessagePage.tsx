import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AUTH_COPY } from '@festie/shared/constants';
import GuestLegalFooter from './GuestLegalFooter';
import PosterLockup from './wrap/PosterLockup';
import { makeStyles, useTokens } from '../hooks/useTokens';

const NAME_HEIGHT = 28;

/** A page outside the tabs that says one thing: the name at the top, the caller's words in the middle, the legal links at the end. Mirrors web MessagePage. */
export default function MessagePage({ children }: { children: ReactNode }) {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + t.spacing[4], paddingBottom: insets.bottom }]}
    >
      <View accessible accessibilityRole="image" accessibilityLabel={AUTH_COPY.wordmark} style={styles.name}>
        <PosterLockup height={NAME_HEIGHT} palette={t.colors} />
      </View>
      <View style={styles.body}>{children}</View>
      <GuestLegalFooter />
    </ScrollView>
  );
}

const useStyles = makeStyles((t) => ({
  page: { flex: 1, backgroundColor: t.colors.bg.primary },
  content: { flexGrow: 1, paddingHorizontal: t.spacing[4] },
  name: { alignSelf: 'flex-start' },
  body: { flexGrow: 1, justifyContent: 'center', paddingVertical: t.spacing[6] },
}));
