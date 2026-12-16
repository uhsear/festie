import { useEffect, useRef, useState } from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import { useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import { mapErrorToUserMessage } from '@festie/shared/services';
import BrandMark from '../../components/BrandMark';
import Button from '../../components/Button';
import { makeStyles, typeStyle } from '../../hooks/useTokens';
import { useAnnounce } from '../../hooks/useAnnounce';

/**
 * Festival route reached via festie.us/f/<slug>[?view=lineup|times] (universal link or festie:// link).
 * Selects the festival, then opens the schedule. The view maps to the schedule tab's own
 * param: lineup -> cards, times -> timeline (timeline falls back to cards without timed sets).
 */

const VIEW_TO_SCHEDULE: Record<string, 'cards' | 'timeline'> = { lineup: 'cards', times: 'timeline' };

const useStyles = makeStyles((t) => ({
  container: { flex: 1, backgroundColor: t.colors.bg.primary, justifyContent: 'center', paddingHorizontal: t.spacing[6] },
  icon: { alignSelf: 'center' as const, marginBottom: t.spacing[3] },
  title: { ...typeStyle('label', 600), color: t.colors.text.primary, textAlign: 'center', marginBottom: t.spacing[2] },
  body: { ...typeStyle('body'), color: t.colors.text.secondary, textAlign: 'center', marginBottom: t.spacing[6] },
}));

function findBySlug(slug: string) {
  const { festivals, archivedFestivals } = useFestivalDataStore.getState();
  return [...festivals, ...archivedFestivals].find((f) => f.slug === slug);
}

export default function FestivalLinkScreen() {
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ slug?: string | string[]; view?: string | string[] }>();
  const slug = (Array.isArray(params.slug) ? params.slug[0] : params.slug) ?? '';
  const view = Array.isArray(params.view) ? params.view[0] : params.view;
  const [outcome, setOutcome] = useState<'busy' | 'missing'>('busy');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      let found = slug ? findBySlug(slug) : undefined;
      // A failed load only means the slug is not found yet; the next list may still have it.
      if (!found && slug) {
        await useFestivalDataStore.getState().loadFestivals().catch(() => undefined);
        found = findBySlug(slug);
      }
      if (!found && slug) {
        await useFestivalDataStore.getState().loadArchivedFestivals().catch(() => undefined);
        found = findBySlug(slug);
      }
      if (!found) {
        setOutcome('missing');
        return;
      }
      try {
        await useFestivalDataStore.getState().selectFestival(found.id);
      } catch (err) {
        useUIStore.getState().showToast(mapErrorToUserMessage(err, "Couldn't switch festivals. Try again."), { kind: 'error' });
      }
      const scheduleView = view ? VIEW_TO_SCHEDULE[view] : undefined;
      router.replace(scheduleView ? { pathname: '/(tabs)', params: { scheduleView } } : '/(tabs)');
    })();
  }, [slug, view, router]);

  const missing = outcome === 'missing';
  useAnnounce(missing ? 'Festival not found. This festival is not available in the app.' : null);

  return (
    <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.icon}>
        <BrandMark />
      </View>
      {missing ? (
        <>
          <Text accessibilityRole="header" style={styles.title}>
            Festival not found
          </Text>
          <Text style={styles.body}>We couldn&apos;t find this festival. It may not be published yet, or the link may be wrong.</Text>
          <Button
            label="Open on web"
            onPress={() => {
              void WebBrowser.openBrowserAsync(`https://festie.us/f/${encodeURIComponent(slug)}`);
            }}
          />
        </>
      ) : (
        <ActivityIndicator accessibilityLabel="Opening festival" />
      )}
    </View>
  );
}
