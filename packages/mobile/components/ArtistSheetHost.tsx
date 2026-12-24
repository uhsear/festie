import { useMemo } from 'react';
import { useSegments } from 'expo-router';
import { Linking, ScrollView, Text, View } from 'react-native';
import { useFestivalDataStore } from '@festie/shared/stores';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { useInterest } from '@festie/shared/hooks/useInterest';
import { useInterestClear } from '@festie/shared/hooks/usePickClear';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { artistLinkEntries, coverLineup, formatDayChip, lineupDays, spotifyAttributionFor } from '@festie/shared/utils';
import { enrichArtistTarget } from '@festie/shared/utils/artistSheet';
import type { Artist, Priority } from '@festie/shared/types';
import { ARCHIVE_COPY, COPY, genreChipLabel } from '@festie/shared/constants';
import { useHaptics } from '../hooks/useHaptics';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { priorityColor } from '../lib/priorityColor';
import { PRIORITY_BUTTONS } from '../lib/prioritySymbol';
import PriorityIcon from './PriorityIcon';
import AppPressable from './AppPressable';
import ArtistLinkPill from './ArtistLinkPill';
import Avatar from './Avatar';
import PressableScale from './PressableScale';
import SheetShell from './SheetShell';
import SpotifyAttribution from './SpotifyAttribution';
import { PickControl } from './SetCardMobile';
import { PICK_FONT_SCALE, useStyles as useSetSheetStyles } from './set-detail/styles';
import { undoNotifier } from '../lib/undoNotifier';

/** The filled or empty "Interested" toggle on one act. A guest's mark stays on the device. */
export function InterestToggle({ entryId, name }: { entryId: string; name: string }) {
  const styles = useStyles();
  const { marked, toggle } = useInterest(entryId);
  const readOnly = useFestivalReadOnly();
  return (
    <AppPressable
      disabled={readOnly}
      style={[styles.interestToggle, marked && styles.interestToggleOn]}
      // toggleInterest rolls the mark back and sets the store error when the write fails, so the toggle already shows the truth.
      onPress={() => toggle().catch(() => {})}
      accessibilityRole="button"
      accessibilityState={{ selected: marked, disabled: readOnly }}
      accessibilityHint={readOnly ? ARCHIVE_COPY.readOnly : undefined}
      accessibilityLabel={`Interested in ${name}`}
    >
      <Text style={[styles.interestText, marked && styles.interestTextOn]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        Interested
      </Text>
    </AppPressable>
  );
}

/**
 * Must, Want or Maybe on an act with no set yet: the same mark as its card, so the sheet never turns a
 * Must into Want or drops it. All three show at once, as under "Your pick" on the set sheet. Clearing
 * offers Undo, as on the card.
 */
function InterestPickRow({ entryId, name }: { entryId: string; name: string }) {
  const t = useTokens();
  const styles = useStyles();
  const pickStyles = useSetSheetStyles();
  const haptics = useHaptics();
  const readOnly = useFestivalReadOnly();
  const { priority, setPriority } = useInterest(entryId);
  const clearInterest = useInterestClear(undoNotifier);
  const pick = (next: Priority | null) => {
    haptics.select();
    if (next === null) clearInterest(entryId, name);
    // setInterestPriority rolls the mark back and sets the store error when the write fails.
    else setPriority(next).catch(() => {});
  };
  if (readOnly) {
    return priority ? (
      <View style={styles.lockedPick}>
        <PickControl artistName={name} myPick={priority} pending={null} onPick={pick} />
      </View>
    ) : null;
  }
  return (
    <View style={pickStyles.priorityRow}>
      {PRIORITY_BUTTONS.map((option) => {
        const active = priority === option.value;
        const accent = priorityColor(t, option.value);
        // Filled coral is reserved for SOS, so an active must is an outline.
        const outline = option.value === 'must';
        const activeInk = outline ? t.colors.text.primary : t.colors.text.onLightAccent;
        return (
          <PressableScale
            key={option.value}
            style={[pickStyles.priorityButton, active && { borderColor: accent }, active && !outline && { backgroundColor: accent }]}
            onPress={() => pick(active ? null : option.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${option.label}, ${name}`}
          >
            <PriorityIcon priority={option.value} size={t.iconSize.sm} color={active ? (outline ? accent : activeInk) : t.colors.text.muted} filled={active} />
            <Text
              style={[pickStyles.pickButtonText, active && { color: activeInk }]}
              maxFontSizeMultiplier={PICK_FONT_SCALE}
              numberOfLines={1}
              textBreakStrategy="simple"
            >
              {option.short + '\u00A0'}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

/** One artist's genres and links, the Spotify logo first, or one line that says there are none. */
function ArtistDetails({ artist }: { artist: Artist }) {
  const styles = useStyles();
  const attribution = spotifyAttributionFor([artist]);
  // The logo pill already opens the artist's Spotify page.
  const links = artistLinkEntries(artist.links).filter((link) => link.url !== attribution?.href);
  if (!artist.photo && !artist.genres?.length && !attribution && links.length === 0) {
    return (
      <Text style={styles.when} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {COPY.artistSheet.empty}
      </Text>
    );
  }
  return (
    <>
      {artist.genres?.length ? (
        <Text style={styles.when} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {artist.genres.map(genreChipLabel).join(' · ')}
        </Text>
      ) : null}
      {attribution || links.length > 0 ? (
        <View style={styles.linkRow}>
          {attribution ? <SpotifyAttribution pill href={attribution.href} /> : null}
          {links.map((link) => (
            <ArtistLinkPill
              key={link.key}
              label={link.label}
              accessibilityLabel={`${artist.name} on ${link.label}`}
              onPress={() =>
                Linking.openURL(link.url).catch(() => useUIStore.getState().showToast("Couldn't open that link.", { kind: 'error' }))
              }
            />
          ))}
        </View>
      ) : null}
    </>
  );
}

/**
 * The one artist sheet: each artist's photo, genres and links, plus the day and the pick row for an
 * announced act. A lone artist billed under their own name shows it once, in the title row. Every artist name in the
 * app opens it through useArtistSheetStore. The root layout mounts it for ordinary screens. The set screen
 * is a native form sheet, and iOS cannot present a second modal from the root while that sheet is up, so
 * the set screen mounts its own copy with `inSetSheet`. Only the copy that matches the focused route shows.
 */
export default function ArtistSheetHost({ inSetSheet = false }: { inSetSheet?: boolean }) {
  const styles = useStyles();
  const target = useArtistSheetStore((s) => s.target);
  const isOpen = useArtistSheetStore((s) => s.isOpen);
  const close = useArtistSheetStore((s) => s.close);
  const sets = useFestivalDataStore((s) => s.sets);
  const days = useFestivalDataStore((s) => s.days);
  const lineup = useFestivalDataStore((s) => s.currentFestival?.lineup);
  const separator = useFestivalDataStore((s) => s.currentFestival?.b2bSeparator);
  const onSetRoute = useSegments()[0] === 'set';
  const shown = useMemo(() => (target ? enrichArtistTarget(target, sets) : null), [target, sets]);
  // A billed name such as "X (Live)" differs from its one artist's name, so both show.
  const solo = shown && shown.artists.length === 1 && shown.artists[0]!.name === shown.title ? shown.artists[0]! : null;
  const entry = shown?.entryId ? lineup?.find((e) => e.id === shown.entryId) : undefined;
  // The Interested view also opens marked acts that already have a set, and their time is not TBA.
  const cover = useMemo(
    () => (entry ? coverLineup([entry], lineupDays(days, sets), separator || 'b2b')[entry.id] : undefined),
    [entry, days, sets, separator],
  );
  const day = cover ? days[cover.dayIndex] : undefined;
  const title = shown ? (
    <View style={solo && styles.titleBesideAvatar}>
      <Text style={styles.title} testID="artist-sheet-title" accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {shown.title}
      </Text>
      {cover?.state === 'announced' ? (
        <Text style={styles.when} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {day ? `${formatDayChip(day).label} · ${COPY.tba.time}` : COPY.tba.group}
        </Text>
      ) : null}
    </View>
  ) : null;
  return (
    <SheetShell visible={isOpen && shown !== null && onSetRoute === inSetSheet} onClose={close} backdropLabel="Close" maxHeight="85%">
      {shown ? (
        <>
          {solo ? (
            <View style={styles.header}>
              <Avatar name={solo.name} image={solo.photo} size="md" decorative />
              {title}
            </View>
          ) : (
            title
          )}
          {shown.entryId ? <InterestPickRow entryId={shown.entryId} name={shown.title} /> : null}
          <ScrollView style={styles.sheetList} contentContainerStyle={styles.sheetListContent}>
            {shown.artists.map((artist, i) => {
              const key = artist.id ?? `${artist.name}-${i}`;
              if (solo) {
                return (
                  <View key={key} style={styles.soloDetails}>
                    <ArtistDetails artist={artist} />
                  </View>
                );
              }
              return (
                <View key={key} style={styles.artist}>
                  <Avatar name={artist.name} image={artist.photo} size="md" />
                  <View style={styles.artistBody}>
                    <Text style={styles.artistName} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      {artist.name}
                    </Text>
                    <ArtistDetails artist={artist} />
                  </View>
                </View>
              );
            })}
          </ScrollView>
        </>
      ) : null}
    </SheetShell>
  );
}

const useStyles = makeStyles((t) => ({
  title: { ...typeStyle('title'), color: t.colors.text.primary },
  header: { flexDirection: 'row', alignItems: 'center', gap: t.spacing[3] },
  titleBesideAvatar: { flex: 1 },
  soloDetails: { gap: t.spacing[2] },
  when: { ...typeStyle('caption'), color: t.colors.text.secondary },
  interestToggle: {
    minHeight: 44,
    paddingHorizontal: t.spacing[3],
    justifyContent: 'center',
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  interestToggleOn: { backgroundColor: t.colors.accent.aqua, borderColor: t.colors.accent.aqua },
  interestText: { ...typeStyle('caption', 600), color: t.colors.text.secondary },
  interestTextOn: { color: t.colors.text.onLightAccent },
  sheetList: { flexGrow: 0 },
  sheetListContent: { gap: t.spacing[4] },
  lockedPick: { alignItems: 'flex-start' },
  artist: { flexDirection: 'row', gap: t.spacing[3], alignItems: 'flex-start' },
  artistBody: { flex: 1, gap: t.spacing[1] },
  artistName: { ...typeStyle('body', 600), color: t.colors.text.primary },
  linkRow: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[2] },
}));
