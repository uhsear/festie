import { useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useAuthStore, useFestivalDataStore, useFestivalStore } from '@festie/shared/stores';
import { useInterestedRows } from '@festie/shared/hooks/useInterest';
import type { LineupEntry } from '@festie/shared/types';
import {
  GUEST_INTEREST_COPY,
  INTEREST_COPY,
  LINEUP_VIEW_KEY,
  interestStatusText,
  groupLineupAlphabetically,
  groupLineupByTier,
  lineupCoveringSets,
  lineupEntryBadge,
  lineupEntryName,
  lineupSetWhen,
  parseLineupView,
  searchLineupEntries,
  selectLineupEntries,
} from '@festie/shared/utils';
import type { AnnouncedLineupModel, LineupView } from '@festie/shared/utils';
import { lineupEntrySegments } from '@festie/shared/utils/artistSheet';
import { useNow } from '../hooks/useNow';
import { makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import { ArtistNameButton } from './ArtistName';
import { InterestToggle } from './ArtistSheetHost';
import AppPressable from './AppPressable';
import SegmentedControl from './SegmentedControl';

const VIEW_OPTIONS: { value: LineupView; label: string }[] = [
  { value: 'poster', label: 'Poster' },
  { value: 'az', label: 'A-Z' },
];

type NameTier = 'tier1' | 'tier2' | 'rest';
// Tier 1 is the top line of the poster, so it gets the largest type.
const nameTier = (tier: number | null): NameTier => (tier === 1 ? 'tier1' : tier === 2 ? 'tier2' : 'rest');

/**
 * The announced lineup: acts the organizer has named before, or without, set times. Mirrors the web
 * component of the same name; every rule (badges, day filter, grouping, search) comes from
 * `@festie/shared/utils`. A search replaces it with the acts that match.
 */
export default function AnnouncedLineup({ model, hPad = 0 }: { model: AnnouncedLineupModel; hPad?: number }) {
  const styles = useStyles();
  const router = useRouter();
  const festival = useFestivalDataStore((s) => s.currentFestival);
  const sets = useFestivalDataStore((s) => s.sets);
  const stages = useFestivalDataStore((s) => s.stages);
  const selectedDay = useFestivalStore((s) => s.selectedDay);
  const searchQuery = useFestivalStore((s) => s.searchQuery);
  const nowMs = useNow(60_000);
  const [view, setView] = useState<LineupView>('poster');
  const [full, setFull] = useState(false);
  // A tap on the switch beats a saved-view read that is still in flight.
  const userChose = useRef(false);
  const interestedRows = useInterestedRows();
  const interestCopy = useAuthStore((s) => s.user) ? INTEREST_COPY : GUEST_INTEREST_COPY;

  useEffect(() => {
    AsyncStorage.getItem(LINEUP_VIEW_KEY)
      .then((raw) => {
        if (!userChose.current) setView(parseLineupView(raw));
      })
      .catch((err: unknown) => console.warn('lineup: could not read the saved view', err));
  }, []);

  const query = (searchQuery ?? '').trim();
  const matches = useMemo(
    () => (query ? searchLineupEntries(model.lineup, model.cover, query) : []),
    [model.lineup, model.cover, query],
  );
  const selection = useMemo(
    () =>
      full
        ? selectLineupEntries(model.lineup, model.cover, sets, { dayIndex: selectedDay, fullLineup: true })
        : model.selection,
    [full, model.lineup, model.cover, model.selection, sets, selectedDay],
  );

  if (!model.visible) return null;

  const separator = festival?.b2bSeparator;
  const changeView = (next: LineupView) => {
    userChose.current = true;
    setView(next);
    AsyncStorage.setItem(LINEUP_VIEW_KEY, next).catch((err: unknown) =>
      console.warn('lineup: could not save the view', err),
    );
  };

  const renderRow = (entry: LineupEntry, tier: NameTier) => {
    const cover = model.cover[entry.id];
    if (!cover) return null;
    const first = cover.state === 'scheduled' ? lineupCoveringSets(cover, sets)[0] : undefined;
    const badges = lineupEntryBadge(entry, cover, model.days, festival?.publishedAt, nowMs);
    const label = lineupEntryName(entry, separator);
    const nameStyle = [styles[tier], cover.state === 'cancelled' && styles.cancelled];
    const sep = separator || 'b2b';
    const name = lineupEntrySegments(entry, separator, cover.state === 'announced').map((seg, i) => (
      <View key={`${seg.label}-${i}`} style={styles.nameRow}>
        {i > 0 ? (
          <Text style={nameStyle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {sep}
          </Text>
        ) : null}
        <ArtistNameButton target={seg.target} textStyle={nameStyle}>
          {seg.label}
        </ArtistNameButton>
      </View>
    ));
    return (
      <View key={entry.id} style={styles.row}>
        <View style={styles.rowText}>
          {name}
          {first ? (
            <AppPressable
              style={styles.rowLink}
              onPress={() => router.push(`/set/${first.id}`)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`${label}, ${lineupSetWhen(first, model.days, stages)}`}
            >
              <Text style={styles.when} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {lineupSetWhen(first, model.days, stages)}
              </Text>
            </AppPressable>
          ) : null}
          {badges.map((badge) => (
            <View key={badge.kind} style={[styles.pill, badge.kind === 'new' && styles.pillNew]}>
              <Text style={[styles.pillText, badge.kind === 'new' && styles.pillTextNew]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {badge.text}
              </Text>
            </View>
          ))}
        </View>
        {cover.state === 'announced' ? <InterestToggle entryId={entry.id} name={label} /> : null}
      </View>
    );
  };

  if (query) {
    if (matches.length === 0) return null;
    return (
      <View style={[styles.search, { marginHorizontal: hPad }]}>
        <Text style={styles.groupHeading} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
          Announced acts
        </Text>
        {matches.map((entry) => renderRow(entry, 'rest'))}
      </View>
    );
  }

  const { summary } = model;
  const viewOptions = [...VIEW_OPTIONS, { value: 'interested' as const, label: `Interested (${interestedRows.length})` }];
  const nothingToList = selection.active.length === 0 && selection.cancelled.length === 0;

  return (
    <View style={[styles.card, { marginHorizontal: hPad }]}>
      <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
        Announced lineup
      </Text>
      <Text style={styles.summary} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {summary.header}
        {interestedRows.length > 0 ? ` · ${interestedRows.length} marked` : ''}
      </Text>
      {model.noSets ? (
        <Text style={styles.summary} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          Set times aren’t out yet. Mark the acts you want to see.
        </Text>
      ) : null}
      {view === 'interested' || interestedRows.length === 0 ? (
        <Text style={styles.summary} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {interestCopy}
        </Text>
      ) : null}

      <View style={styles.controls}>
        <View style={styles.viewSwitch}>
          {/* Beside "Full lineup" the three words do not fit on a phone of 375 pt or at large text. */}
          <SegmentedControl wrap options={viewOptions} value={view} onChange={changeView} accessibilityLabel="Lineup view" />
        </View>
        {summary.scheduled > 0 ? (
          <AppPressable
            style={[styles.fullToggle, full && styles.fullToggleOn]}
            onPress={() => setFull((on) => !on)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ selected: full }}
            accessibilityLabel="Full lineup"
          >
            <Text style={[styles.fullToggleText, full && styles.fullToggleTextOn]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Full lineup
            </Text>
          </AppPressable>
        ) : null}
      </View>

      {view === 'interested' ? (
        <View style={styles.groups}>
          {interestedRows.length === 0 ? (
            <Text style={styles.empty} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              You have not marked any acts yet.
            </Text>
          ) : (
            interestedRows.map((row) => {
              const label = lineupEntryName(row.entry, separator);
              const status = interestStatusText(row);
              return (
                <View key={row.entry.id} style={styles.row}>
                  <View style={styles.rowText}>
                    <ArtistNameButton
                      target={{ title: label, artists: row.entry.artists, entryId: row.status === 'cancelled' ? undefined : row.entry.id }}
                      textStyle={[styles.rest, row.status === 'cancelled' && styles.cancelled]}
                    >
                      {label}
                    </ArtistNameButton>
                    {status ? (
                      <Text style={styles.when} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {status}
                      </Text>
                    ) : null}
                  </View>
                  {row.status !== 'cancelled' ? <InterestToggle entryId={row.entry.id} name={label} /> : null}
                </View>
              );
            })
          )}
        </View>
      ) : nothingToList ? (
        <Text style={styles.empty} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {summary.scheduled > 0
            ? 'Every announced act for this day is on the timetable. Open the full lineup to see them.'
            : 'No announced acts for this day yet.'}
        </Text>
      ) : view === 'poster' ? (
        <View style={styles.groups}>
          {groupLineupByTier(selection.active).map((group) => (
            <View key={group.tier ?? 'none'}>{group.entries.map((entry) => renderRow(entry, nameTier(group.tier)))}</View>
          ))}
        </View>
      ) : (
        <View style={styles.groups}>
          {groupLineupAlphabetically(selection.active, separator).map((group) => (
            <View key={group.letter}>
              <Text style={styles.groupHeading} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {group.letter}
              </Text>
              {group.entries.map((entry) => renderRow(entry, 'rest'))}
            </View>
          ))}
        </View>
      )}

      {view !== 'interested' && selection.cancelled.length > 0 ? (
        <View style={styles.groups}>
          <Text style={styles.groupHeading} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Cancelled
          </Text>
          {selection.cancelled.map((entry) => renderRow(entry, 'rest'))}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    marginTop: t.spacing[3],
    padding: t.spacing[4],
    gap: t.spacing[1],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.card,
  },
  search: { marginTop: t.spacing[3], gap: t.spacing[1] },
  title: { ...typeStyle('title'), color: t.colors.text.primary },
  summary: { ...typeStyle('label'), color: t.colors.text.secondary },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: t.spacing[2],
    marginTop: t.spacing[2],
  },
  viewSwitch: { flexGrow: 1, flexBasis: 160 },
  fullToggle: {
    minHeight: 44,
    paddingHorizontal: t.spacing[4],
    justifyContent: 'center',
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  fullToggleOn: { backgroundColor: t.colors.accent.aqua, borderColor: t.colors.accent.aqua },
  fullToggleText: { ...typeStyle('label', 600), color: t.colors.text.secondary },
  fullToggleTextOn: { color: t.colors.text.onLightAccent },
  empty: { ...typeStyle('label'), color: t.colors.text.secondary, marginTop: t.spacing[3] },
  groups: { marginTop: t.spacing[3], gap: t.spacing[1] },
  groupHeading: { ...typeStyle('label', 600), color: t.colors.text.secondary },
  // The toggle keeps the right edge of its own act's row; only the name and badges wrap, so it never lands between two acts.
  row: { flexDirection: 'row', alignItems: 'flex-start', columnGap: t.spacing[2], paddingVertical: t.spacing[2] },
  rowText: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    alignContent: 'center',
    columnGap: t.spacing[2],
    rowGap: t.spacing[1],
  },
  rowLink: { minHeight: 44, justifyContent: 'center' },
  tier1: { ...typeStyle('heading'), color: t.colors.text.primary },
  tier2: { ...typeStyle('title'), color: t.colors.text.primary },
  rest: { ...typeStyle('body', 500), color: t.colors.text.primary },
  cancelled: { textDecorationLine: 'line-through', color: t.colors.text.muted },
  when: { ...typeStyle('caption'), color: t.colors.text.secondary },
  pill: {
    paddingHorizontal: t.spacing[2],
    paddingVertical: 2,
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  nameRow: { flexDirection: 'row', alignItems: 'baseline', gap: t.spacing[1], flexShrink: 1 },
  pillNew: { borderColor: t.colors.accent.aqua },
  pillText: { ...typeStyle('caption'), color: t.colors.text.secondary },
  pillTextNew: { color: t.colors.accent.aqua },
}));
