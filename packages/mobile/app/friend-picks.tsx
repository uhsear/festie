import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, findNodeHandle, View, Text, FlatList } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useFestivalEnded } from '@festie/shared/hooks';
import { selectMyPicks, useAuthStore, useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import { fetchSharedPicks, mapErrorToUserMessage, type SharedPicksPayload } from '@festie/shared/services';
import {
  SHARED_PICKS_BAD_LINK as BAD_LINK,
  bulkSaveByPriority,
  compareSharedPicks,
  defaultSharedPickTicks,
  isSharedPicksFestivalOver,
  isSharedPicksRetryable,
  parseSharedPicksRef,
  planSharedPicksAdd,
  sharedPicksErrorText,
  type ComparedSet,
} from '@festie/shared/utils';
import { COPY, PRIORITY_SYMBOLS, SET_SHEET_COPY, signInTo } from '@festie/shared/constants';
import type { Priority } from '@festie/shared/types';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { setReturnTo } from '../lib/returnTo';
import { safeStageColor } from '../lib/stageColor';
import { ensureStageTextContrast } from '../lib/stageTextContrast';
import PriorityIcon from '../components/PriorityIcon';
import AppPressable from '../components/AppPressable';
import Button from '../components/Button';
import EmptyState from '../components/EmptyState';
import LoadErrorState from '../components/LoadErrorState';
import LoadingState from '../components/LoadingState';
import { ArtistNameButton } from '../components/ArtistName';

type Item = { kind: 'day'; key: string; label: string } | { kind: 'row'; key: string; row: ComparedSet };

export default function FriendPicksScreen() {
  const t = useTokens();
  const styles = useStyles();
  const router = useRouter();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const { from, add } = useLocalSearchParams<{ from?: string; add?: string }>();
  const listRef = useRef<FlatList<Item>>(null);
  const scrolledToAdd = useRef(false);
  const addSettle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const ref = parseSharedPicksRef(from);

  const user = useAuthStore((s) => s.user);
  const currentFestivalId = useFestivalDataStore((s) => s.currentFestivalId);
  const currentProfile = useFestivalDataStore((s) => s.currentProfile);
  const myPicks = useFestivalDataStore(selectMyPicks);
  // Archived or over: comparing still works, but there is nothing left to add or join.
  const readOnly = useFestivalEnded();
  const festivals = useFestivalDataStore((s) => s.festivals);
  // On a cold start the festival list is still empty, so a null current festival is not yet a real choice.
  const festivalsPending = useFestivalDataStore((s) => s.isLoading || (s.festivals.length === 0 && !s.error));

  const [payload, setPayload] = useState<SharedPicksPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!ref);
  const [retryable, setRetryable] = useState(false);
  const [reload, setReload] = useState(0);
  // null until the first toggle, so the default ticks follow the comparison instead of being re-seeded.
  const [userTicks, setUserTicks] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [joining, setJoining] = useState(false);
  const addHeadingRef = useRef<ComponentRef<typeof Text>>(null);

  useEffect(() => {
    if (!ref) return;
    let cancelled = false;
    fetchSharedPicks(ref)
      .then((data) => {
        if (cancelled) return;
        setPayload(data);
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(sharedPicksErrorText(err));
        setRetryable(isSharedPicksRetryable(err));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ref, reload]);

  const sameFestival = !!payload && currentFestivalId === payload.festivalId;
  // During a festival switch the store still holds the other festival's profile, so its picks do not count here.
  const otherProfile = !!currentProfile && currentProfile.festivalId !== payload?.festivalId;
  const mine = sameFestival && !otherProfile ? myPicks ?? undefined : undefined;
  const comparison = useMemo(() => (payload ? compareSharedPicks(payload, mine) : null), [payload, mine]);

  const items = useMemo<Item[]>(
    () =>
      (comparison?.days ?? []).flatMap((d) => [
        { kind: 'day' as const, key: `day-${d.dayIndex}`, label: d.label },
        ...d.rows.map((row) => ({ kind: 'row' as const, key: row.setId, row })),
      ]),
    [comparison],
  );

  const ticked = useMemo(() => userTicks ?? defaultSharedPickTicks(comparison), [userTicks, comparison]);

  const toggle = useCallback(
    (setId: string) => {
      const next = new Set(ticked);
      if (!next.delete(setId)) next.add(setId);
      setUserTicks(next);
    },
    [ticked],
  );

  const canAdd = !!user && !!currentProfile && !!mine && !readOnly;
  const addableCount = items.filter((i) => i.kind === 'row' && i.row.addable).length;
  const plan = useMemo(() => (comparison ? planSharedPicksAdd(comparison, ticked) : null), [comparison, ticked]);

  const handleAdd = useCallback(async () => {
    if (!plan || !plan.total || busy) return;
    setBusy(true);
    try {
      const store = useFestivalDataStore.getState();
      const added = await bulkSaveByPriority(plan.byPriority, store.bulkSavePicks);
      setUserTicks(new Set());
      // The add bar and checkboxes unmount once nothing is addable; hand screen-reader focus to the section heading.
      const heading = findNodeHandle(addHeadingRef.current);
      if (heading) AccessibilityInfo.setAccessibilityFocus(heading);
      haptics.success();
      useUIStore.getState().showToast(COPY.picks.added(added), {
        kind: 'success',
        onUndo: () => {
          void store
            .restorePicks(plan.previous)
            .then(() =>
              useUIStore.getState().showToast(COPY.picks.undone, { kind: 'success' }),
            )
            .catch((err) => {
              haptics.warning();
              useUIStore
                .getState()
                .showToast(mapErrorToUserMessage(err, "Couldn't undo. Try again."), { kind: 'error' });
            });
        },
      });
    } catch (err) {
      haptics.warning();
      useUIStore.getState().showToast(mapErrorToUserMessage(err, "Couldn't add the picks. Try again."), { kind: 'error' });
    } finally {
      setBusy(false);
    }
  }, [plan, busy, haptics]);

  // `add=1` (the web hash link) jumps to the Add section and gives it screen-reader focus, once.
  // The section renders only once the profile is in, which can be after the picks.
  // The list lays out rows in batches, so follow its end until the size is quiet or the user drags.
  // FlatList.scrollToEnd aims at the rows measured so far and stops short; the scroll view knows the real end.
  const jumpToAdd = useCallback(() => {
    if (add !== '1' || !canAdd || scrolledToAdd.current) return;
    listRef.current?.getScrollResponder()?.scrollToEnd({ animated: false });
    clearTimeout(addSettle.current);
    addSettle.current = setTimeout(() => {
      scrolledToAdd.current = true;
      const heading = findNodeHandle(addHeadingRef.current);
      if (heading) AccessibilityInfo.setAccessibilityFocus(heading);
    }, 500);
  }, [add, canAdd]);
  useEffect(() => {
    jumpToAdd();
    return () => clearTimeout(addSettle.current);
  }, [jumpToAdd]);
  const stopJump = () => {
    if (!canAdd) return;
    scrolledToAdd.current = true;
    clearTimeout(addSettle.current);
  };

  // Sign-in sends the user back to this shared link instead of the home tab.
  const goAuth = (route: '/(auth)/login' | '/(auth)/register') => {
    setReturnTo(`/friend-picks?from=${encodeURIComponent(from ?? '')}${add === '1' ? '&add=1' : ''}`);
    router.push(route);
  };

  // A cold deep link has no back stack, so every dead end offers a way into the app.
  const openFestie = { label: 'Open Festie', onPress: () => router.replace('/(tabs)') };

  const screen = <Stack.Screen options={{ title: 'Friend picks', headerShown: true }} />;

  if (!ref) {
    return (
      <>
        {screen}
        <EmptyState icon="link-outline" title={BAD_LINK} action={openFestie} illustration="notFound" />
      </>
    );
  }
  if (loading) {
    return (
      <>
        {screen}
        <LoadingState label="Loading picks…" />
      </>
    );
  }
  if (error || !payload || !comparison) {
    return (
      <>
        {screen}
        <LoadErrorState
          title={error ?? BAD_LINK}
          action={
            error && retryable
              ? {
                  label: 'Try again',
                  onPress: () => {
                    setError(null);
                    setLoading(true);
                    setReload((n) => n + 1);
                  },
                }
              : openFestie
          }
          secondaryAction={
            error && retryable
              ? openFestie
              : !user
                ? { label: COPY.auth.createAccount, onPress: () => goAuth('/(auth)/register') }
                : undefined
          }
        />
      </>
    );
  }

  const { username, festivalName } = payload;
  // readOnly speaks for the selected festival only, and a guest can open a link to another one.
  const linkOver = sameFestival && !festivalsPending ? readOnly : isSharedPicksFestivalOver(payload, festivals);

  const banner = !user ? (
    <View style={styles.banner}>
      <Text style={styles.bannerText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {signInTo(add === '1' && !linkOver ? 'add these picks' : 'compare these picks with yours')}
      </Text>
      <View style={styles.bannerActions}>
        <Button label={COPY.auth.signIn} size="sm" onPress={() => goAuth('/(auth)/login')} />
        <Button label={COPY.auth.createAccount} size="sm" variant="secondary" onPress={() => goAuth('/(auth)/register')} />
      </View>
    </View>
  ) : !sameFestival && !(currentFestivalId === null && festivalsPending) ? (
    <View style={styles.banner}>
      <Text style={styles.bannerText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        These picks are for {festivalName}.
      </Text>
      <Button
        label={`Switch to ${festivalName}`}
        size="sm"
        loading={switching}
        onPress={async () => {
          setSwitching(true);
          try {
            await useFestivalDataStore.getState().selectFestival(payload.festivalId);
          } catch (err) {
            useUIStore.getState().showToast(mapErrorToUserMessage(err, "Couldn't switch festivals. Try again."), { kind: 'error' });
          } finally {
            setSwitching(false);
          }
        }}
      />
    </View>
  ) : !currentProfile && !readOnly ? (
    <View style={styles.banner}>
      <Text style={styles.bannerText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        You haven't joined {festivalName} yet. Join it to compare and add picks.
      </Text>
      <Button
        label={SET_SHEET_COPY.join.cta}
        size="sm"
        loading={joining}
        loadingLabel={SET_SHEET_COPY.join.busy}
        onPress={async () => {
          setJoining(true);
          try {
            await useFestivalDataStore.getState().joinFestival(payload.festivalId);
          } catch (err) {
            useUIStore.getState().showToast(mapErrorToUserMessage(err, SET_SHEET_COPY.join.failure), { kind: 'error' });
          } finally {
            setJoining(false);
          }
        }}
      />
    </View>
  ) : null;

  const header = (
    <View style={styles.header}>
      <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">
        {`${username}'s ${festivalName} picks`}
      </Text>
      {mine ? (
        <Text style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {`${comparison.counts.both} in common · ${comparison.counts.theirsOnly} only ${username} · ${comparison.counts.mineOnly} only you`}
        </Text>
      ) : null}
      {canAdd && addableCount > 0 ? (
        <Text style={styles.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          Their Must See picks are ticked. Nothing changes until you tap Add. A pick you already rated higher stays as it
          is.
        </Text>
      ) : null}
      {banner}
      {items.length === 0 ? (
        <Text style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {`${username} has no picks for ${festivalName} yet.`}
        </Text>
      ) : null}
    </View>
  );

  const footer = (
    <View style={styles.footer}>
      {comparison.missing > 0 ? (
        <Text style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {`${comparison.missing} of their picks are no longer in the lineup.`}
        </Text>
      ) : null}
      {canAdd ? (
        <View style={styles.addSection}>
          <Text
            ref={addHeadingRef}
            style={styles.sectionTitle}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            accessibilityRole="header"
          >
            {COPY.picks.addTheirs}
          </Text>
          {addableCount === 0 ? (
            <Text style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityLiveRegion="polite">
              You already have all of their picks.
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  const renderItem = ({ item }: { item: Item }) => {
    if (item.kind === 'day') {
      return (
        <Text style={styles.dayHeader} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">
          {item.label}
        </Text>
      );
    }
    const { row } = item;
    const mark = row.bucket === 'both' ? 'Both' : row.bucket === 'theirs' ? `Only ${username}` : 'Only you';
    const checked = ticked.has(row.setId);
    const stageColor = safeStageColor(row.stageColor ?? undefined, t.colors.text.secondary);
    const stageTextColor = ensureStageTextContrast(stageColor, t.colors.bg.card);
    const marks: { label: string; priority: Priority }[] = [];
    if (row.theirs) marks.push({ label: username, priority: row.theirs });
    if (row.mine) marks.push({ label: 'You', priority: row.mine });
    return (
      <View style={styles.row}>
        {canAdd && row.addable ? (
          <AppPressable
            onPress={() => toggle(row.setId)}
            style={styles.checkbox}
            accessibilityRole="checkbox"
            accessibilityState={{ checked }}
            accessibilityLabel={`${row.artist}, ${row.time}`}
          >
            <Ionicons
              name={checked ? 'checkbox' : 'square-outline'}
              size={t.iconSize.lg}
              color={checked ? t.colors.accent.aqua : t.colors.text.secondary}
            />
          </AppPressable>
        ) : null}
        <View style={styles.rowBody}>
          <ArtistNameButton name={row.artist} textStyle={styles.artist} numberOfLines={2} />
          <View style={styles.meta}>
            <Text style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {row.time}
            </Text>
            {row.stage ? (
              <View style={[styles.stageBadge, { borderColor: stageTextColor }]}>
                <Text style={[styles.stageText, { color: stageTextColor }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {row.stage}
                </Text>
              </View>
            ) : null}
            {mine ? (
              <Text style={styles.markText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {mark}
              </Text>
            ) : null}
          </View>
          <View style={styles.meta}>
            {marks.map((m) => (
              <View key={m.label} style={styles.markItem}>
                <PriorityIcon priority={m.priority} size={t.iconSize.compact} color={t.colors.text.secondary} filled />
                <Text style={styles.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {`${m.label}: ${PRIORITY_SYMBOLS[m.priority].label}`}
                </Text>
              </View>
            ))}
          </View>
        </View>
      </View>
    );
  };

  // Pinned so the primary action stays in reach however long their list is.
  const addBar =
    canAdd && addableCount > 0 ? (
      <View style={[styles.addBar, { paddingBottom: Math.max(t.spacing[3], insets.bottom) }]}>
        <Button
          label={plan && plan.total > 0 ? COPY.picks.addCount(plan.total) : 'Tick sets to add'}
          onPress={() => void handleAdd()}
          disabled={!plan || plan.total === 0}
          loading={busy}
        />
      </View>
    ) : null;

  return (
    <View style={styles.screen}>
      {screen}
      <FlatList
        ref={listRef}
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingBottom: Math.max(t.spacing[8], insets.bottom + t.spacing[4]) }]}
        data={items}
        keyExtractor={(i) => i.key}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        extraData={ticked}
        onLayout={jumpToAdd}
        onContentSizeChange={jumpToAdd}
        onScrollBeginDrag={stopJump}
      />
      {addBar}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.colors.bg.primary },
  addBar: {
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[3],
    borderTopWidth: 1,
    borderTopColor: t.colors.border.light,
    backgroundColor: t.colors.bg.secondary,
  },
  container: { flex: 1, backgroundColor: t.colors.bg.primary },
  content: { padding: t.spacing[4], gap: t.spacing[2], paddingBottom: t.spacing[8] },
  header: { gap: t.spacing[2], marginBottom: t.spacing[2] },
  footer: { gap: t.spacing[3], marginTop: t.spacing[3] },
  title: { ...typeStyle('title'), color: t.colors.text.primary },
  sectionTitle: { ...typeStyle('label'), color: t.colors.text.primary },
  body: { ...typeStyle('body'), color: t.colors.text.secondary },
  hint: { ...typeStyle('caption'), color: t.colors.text.secondary },
  banner: {
    gap: t.spacing[2],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.light,
    backgroundColor: t.colors.bg.card,
  },
  bannerText: { ...typeStyle('body'), color: t.colors.text.primary },
  bannerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[2] },
  addSection: { gap: t.spacing[2] },
  dayHeader: { ...typeStyle('label'), color: t.colors.text.primary, marginTop: t.spacing[3] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    backgroundColor: t.colors.bg.card,
  },
  checkbox: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  rowBody: { flex: 1, gap: t.spacing[1] },
  artist: { ...typeStyle('label'), color: t.colors.text.primary },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.spacing[2] },
  markItem: { flexDirection: 'row', alignItems: 'center', gap: t.spacing[1] },
  stageBadge: {
    paddingHorizontal: t.spacing[2],
    borderRadius: t.radii.pill,
    borderWidth: 1,
  },
  stageText: { ...typeStyle('caption') },
  markText: { ...typeStyle('caption', 700), color: t.colors.text.primary },
}));
