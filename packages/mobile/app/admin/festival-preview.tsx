import { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, RefreshControl } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchFestivalPreview } from '@festie/shared/services';
import type { FestivalScope } from '@festie/shared/services';
import { useAuthStore } from '@festie/shared/stores';
import { resolveStageColor, type FestivalPreview } from '@festie/shared/utils';
import AppPressable from '../../components/AppPressable';
import SectionLabel from '../../components/SectionLabel';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';

/**
 * Admin festival preview — a read-only view of what attendees see for one
 * festival: day-by-day sets, data warnings, the announced lineup, and the stage list.
 *
 * Reached from the Festivals card on /admin or the organizer list (?id=, ?scope=admin|manage,
 * default admin). Reads GET /:scope/festivals/:id through fetchFestivalPreview and never touches
 * the festival store, so the user's own active festival does not change.
 *
 * Gated on isAdmin or scope=manage (the server enforces organizer access); anyone else sees an
 * "Admins only" EmptyState.
 */

export default function AdminFestivalPreviewScreen() {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { id, scope: scopeParam } = useLocalSearchParams<{ id?: string; scope?: string }>();
  const scope: FestivalScope = scopeParam === 'manage' ? 'manage' : 'admin';
  const allowed = useAuthStore((s) => s.isAdmin) || scope === 'manage';

  const [preview, setPreview] = useState<FestivalPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [dayKey, setDayKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setError(false);
    try {
      const next = await fetchFestivalPreview(id, scope);
      setPreview(next);
      setDayKey((prev) => (prev && next.days.some((d) => d.key === prev) ? prev : (next.days[0]?.key ?? null)));
    } catch {
      setError(true);
    }
  }, [id, scope]);

  useEffect(() => {
    if (!allowed || !id) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once guard: nothing to fetch, so clear the initial loading flag. Tied to the fetch lifecycle, not derivable from render inputs.
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    load().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [allowed, id, load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  if (!allowed) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ headerShown: true, title: 'Preview' }} />
        <EmptyState
          icon="lock-closed-outline"
          title="Admins only"
          message="This area is restricted to festival administrators."
        />
      </View>
    );
  }

  const day = preview?.days.find((d) => d.key === dayKey) ?? null;

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ headerShown: true, title: 'Preview' }} />
      {loading ? (
        <LoadingState label="Loading preview" />
      ) : !id ? (
        <EmptyState icon="calendar-outline" title="No festival selected" message="Open a festival from the admin list to preview it." />
      ) : error || !preview ? (
        <LoadErrorState
          title="Couldn't load the preview"
          message="Something went wrong reaching the server."
          action={{ label: 'Try again', onPress: () => void load() }}
        />
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingBottom: Math.max(t.spacing[6], insets.bottom + t.spacing[2]) },
          ]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void onRefresh()}
              tintColor={t.colors.accent.aqua}
              colors={[t.colors.accent.aqua]}
              progressBackgroundColor={t.colors.bg.secondary}
            />
          }
        >
          <Text style={styles.title} accessibilityRole="header">
            Preview: {preview.name}
          </Text>
          <Text style={styles.hint}>
            What attendees see. Read-only. Your own festival does not change.
          </Text>
          {preview.dateRange || preview.location ? (
            <Text style={styles.hint}>{[preview.dateRange, preview.location].filter(Boolean).join(' · ')}</Text>
          ) : null}

          {preview.warnings.length > 0 ? (
            <View style={styles.warnCard} accessibilityRole="alert">
              {preview.warnings.map((w) => (
                <View key={w} style={styles.warnRow}>
                  <Ionicons name="warning-outline" size={t.iconSize.compact} color={t.colors.status.warning} />
                  <Text style={styles.warnText}>{w}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {preview.days.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {preview.days.map((d) => {
              const selected = d.key === dayKey;
              return (
                <AppPressable
                  key={d.key}
                  style={[styles.chip, selected && styles.chipActive]}
                  onPress={() => setDayKey(d.key)}
                  accessibilityRole="button"
                  accessibilityLabel={d.label}
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.chipLabel, selected && styles.chipLabelActive]}>{d.label}</Text>
                </AppPressable>
              );
            })}
          </ScrollView>
          ) : null}

          <View style={styles.card}>
            {day && day.sets.length > 0 ? (
              day.sets.map((s, i) => (
                <View key={s.id} style={[styles.row, i < day.sets.length - 1 && styles.rowDivider]}>
                  <View
                    style={[styles.dot, { backgroundColor: resolveStageColor(s.stageColor, t.colors.text.muted) }]}
                  />
                  <View style={styles.rowBody}>
                    <Text style={styles.rowTitle}>{s.artist}</Text>
                    <Text style={styles.hint}>
                      {[s.time.trim() || 'Time TBA', s.stageName].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                </View>
              ))
            ) : (
              <View style={styles.row}>
                <Text style={styles.hint}>{preview.days.length === 0 ? 'No days yet.' : 'No sets on this day.'}</Text>
              </View>
            )}
          </View>

          {preview.lineup.length > 0 ? (
            <>
              <SectionLabel>Announced acts ({preview.lineup.length})</SectionLabel>
              <View style={styles.card}>
                {preview.lineup.map((entry, i) => (
                  <View key={entry.id} style={[styles.row, i < preview.lineup.length - 1 && styles.rowDivider]}>
                    <View style={styles.rowBody}>
                      <Text style={styles.rowTitle}>{entry.name}</Text>
                      <Text style={styles.hint}>
                        {[
                          entry.tier !== null ? `Tier ${entry.tier}` : null,
                          entry.dayLabel || 'Day TBA',
                          entry.status === 'cancelled' ? 'Cancelled' : entry.scheduled ? 'Scheduled' : 'Announced',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </>
          ) : null}

          <SectionLabel>Stages</SectionLabel>
          <View style={styles.card}>
            {preview.stages.length > 0 ? (
              preview.stages.map((s, i) => (
                <View key={s.id} style={[styles.row, i < preview.stages.length - 1 && styles.rowDivider]}>
                  <View
                    style={[styles.dot, { backgroundColor: resolveStageColor(s.color, t.colors.text.muted) }]}
                  />
                  <View style={styles.rowBody}>
                    <Text style={styles.rowTitle}>{s.name}</Text>
                  </View>
                  <Text style={styles.hint}>{s.pinned ? 'On map' : 'No map pin'}</Text>
                </View>
              ))
            ) : (
              <View style={styles.row}>
                <Text style={styles.hint}>No stages.</Text>
              </View>
            )}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  scroll: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[3],
    gap: t.spacing[2],
  },
  title: {
    ...typeStyle('heading'),
    color: t.colors.text.primary,
  },
  hint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  warnCard: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.status.warning,
    padding: t.spacing[3],
    gap: t.spacing[1],
  },
  warnRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: t.spacing[2],
  },
  warnText: {
    flex: 1,
    ...typeStyle('caption'),
    color: t.colors.text.primary,
  },
  chips: {
    gap: t.spacing[2],
    paddingVertical: t.spacing[2],
  },
  chip: {
    minHeight: 44,
    paddingHorizontal: t.spacing[4],
    borderRadius: t.radii.default,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  chipActive: {
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.ring.aqua,
  },
  chipLabel: {
    ...typeStyle('label', 600),
    color: t.colors.text.secondary,
  },
  chipLabelActive: {
    color: t.colors.accent.aqua,
  },
  card: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    minHeight: 56,
  },
  rowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border.default,
  },
  rowBody: {
    flex: 1,
    gap: t.spacing[1],
  },
  rowTitle: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
}));
