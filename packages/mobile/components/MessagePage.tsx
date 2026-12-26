import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BrandWordmark from './BrandWordmark';
import GuestLegalFooter from './GuestLegalFooter';
import { makeStyles, useTokens } from '../hooks/useTokens';

/** A page outside the tabs that says one thing: the name where the sign-in screens have it, the caller's words in the middle, the legal links at the end. Mirrors web MessagePage. */
export default function MessagePage({ children }: { children: ReactNode }) {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + t.spacing[6], paddingBottom: insets.bottom }]}
    >
      <BrandWordmark />
      <View style={styles.body}>{children}</View>
      <GuestLegalFooter />
    </ScrollView>
  );
}

const useStyles = makeStyles((t) => ({
  page: { flex: 1, backgroundColor: t.colors.bg.primary },
  content: { flexGrow: 1, paddingHorizontal: t.spacing[4] },
  // The name brings the space above the words.
  body: { flexGrow: 1, justifyContent: 'center', paddingBottom: t.spacing[6] },
}));
