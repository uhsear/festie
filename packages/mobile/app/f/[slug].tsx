import { useEffect, useState } from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import { useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { buildFestivalPageUrl, findFestivalBySlug, scheduleViewForLink } from '@festie/shared/utils';
import BrandMark from '../../components/BrandMark';
import Button from '../../components/Button';
import { makeStyles, typeStyle } from '../../hooks/useTokens';
import { useAnnounce } from '../../hooks/useAnnounce';
import { leaveLink } from '../../lib/leaveSheet';

/**
 * Festival route reached via festie.us/f/<slug>[?view=lineup|times] (universal link or festie:// link).
 * Selects the festival, then opens the schedule. The view maps to the schedule tab's own
 * param: lineup -> cards, times -> timeline (timeline falls back to cards without timed sets).
 */

const useStyles = makeStyles((t) => ({
  container: { flex: 1, backgroundColor: t.colors.bg.primary, justifyContent: 'center', paddingHorizontal: t.spacing[6] },
  icon: { alignSelf: 'center' as const, marginBottom: t.spacing[3] },
  title: { ...typeStyle('label', 600), color: t.colors.text.primary, textAlign: 'center', marginBottom: t.spacing[2] },
  body: { ...typeStyle('body'), color: t.colors.text.secondary, textAlign: 'center', marginBottom: t.spacing[6] },
}));

function findBySlug(slug: string) {
  const { festivals, archivedFestivals } = useFestivalDataStore.getState();
  return findFestivalBySlug([festivals, archivedFestivals], slug);
}

export default function FestivalLinkScreen() {
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ slug?: string | string[]; view?: string | string[] }>();
  const slug = (Array.isArray(params.slug) ? params.slug[0] : params.slug) ?? '';
  const view = Array.isArray(params.view) ? params.view[0] : params.view;
  const [outcome, setOutcome] = useState<'busy' | 'missing' | 'failed'>('busy');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // Leaving the screen, or opening another link, must not switch festival or navigate later.
    let cancelled = false;
    (async () => {
      let found = slug ? findBySlug(slug) : undefined;
      // A failed load is not "not found": the next list may still have it, and if none does the user can retry.
      let loadFailed = false;
      if (!found && slug) {
        await useFestivalDataStore.getState().loadFestivals().catch(() => { loadFailed = true; });
        if (cancelled) return;
        found = findBySlug(slug);
      }
      if (!found && slug) {
        await useFestivalDataStore.getState().loadArchivedFestivals().catch(() => { loadFailed = true; });
        if (cancelled) return;
        found = findBySlug(slug);
      }
      if (!found) {
        setOutcome(loadFailed ? 'failed' : 'missing');
        return;
      }
      let switched = true;
      try {
        await useFestivalDataStore.getState().selectFestival(found.id);
      } catch (err) {
        switched = false;
        useUIStore.getState().showToast(mapErrorToUserMessage(err, "Couldn't switch festivals. Try again."), { kind: 'error' });
      }
      if (cancelled) return;
      // After a failed switch the tabs show the previous festival, so its remembered view must not change.
      const scheduleView = switched ? scheduleViewForLink(view) : undefined;
      leaveLink(router, scheduleView ? { pathname: '/(tabs)', params: { scheduleView } } : '/(tabs)');
    })();
    return () => { cancelled = true; };
  }, [slug, view, router, attempt]);

  const missing = outcome === 'missing';
  const failed = outcome === 'failed';
  useAnnounce(missing ? 'Festival not found. This festival is not available in the app.' : failed ? "Couldn't load festivals. Check your connection and retry." : null);

  return (
    <>
    <Stack.Screen options={{ title: 'Festival' }} />
    <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.icon}>
        <BrandMark />
      </View>
      {failed ? (
        <>
          <Text accessibilityRole="header" style={styles.title}>
            Couldn&apos;t load festivals
          </Text>
          <Text style={styles.body}>Check your connection and try again.</Text>
          <Button label={RETRY_LABEL} onPress={() => {
              setOutcome('busy');
              setAttempt((n) => n + 1);
            }} />
          <Button label="Go to schedule" variant="ghost" onPress={() => leaveLink(router, '/(tabs)')} />
        </>
      ) : missing ? (
        <>
          <Text accessibilityRole="header" style={styles.title}>
            Festival not found
          </Text>
          <Text style={styles.body}>We couldn&apos;t find this festival. It may not be published yet, or the link may be wrong.</Text>
          <Button
            label="Open on web"
            onPress={() => {
              void WebBrowser.openBrowserAsync(buildFestivalPageUrl(slug));
            }}
          />
          <Button label="Go to schedule" variant="ghost" onPress={() => leaveLink(router, '/(tabs)')} />
        </>
      ) : (
        <ActivityIndicator accessibilityLabel="Opening festival" />
      )}
    </View>
    </>
  );
}
