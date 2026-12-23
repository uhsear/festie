import { useMemo } from 'react';
import { useSegments } from 'expo-router';
import { Linking, ScrollView, Text, View } from 'react-native';
import { useFestivalDataStore } from '@festie/shared/stores';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { useInterest } from '@festie/shared/hooks/useInterest';
import { useInterestClear } from '@festie/shared/hooks/usePickClear';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { artistLinkEntries, spotifyAttributionFor } from '@festie/shared/utils';
import { enrichArtistTarget } from '@festie/shared/utils/artistSheet';
import type { Artist } from '@festie/shared/types';
import { ARCHIVE_COPY, COPY, genreChipLabel } from '@festie/shared/constants';
import { makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import AppPressable from './AppPressable';
import ArtistLinkPill from './ArtistLinkPill';
import Avatar from './Avatar';
import SheetShell from './SheetShell';
import SpotifyAttribution from './SpotifyAttribution';
import { PickControl } from './SetCardMobile';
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
 * Must, Want or Maybe on an act with no set yet: the same control and the same mark as its card, so the
 * sheet never turns a Must into Want or drops it. Clearing offers Undo, as on the card.
 */
function InterestPickRow({ entryId, name }: { entryId: string; name: string }) {
  const { priority, setPriority } = useInterest(entryId);
  const clearInterest = useInterestClear(undoNotifier);
  return (
    <PickControl
      artistName={name}
      myPick={priority}
      pending={null}
      onPick={(next) => {
        if (next === null) clearInterest(entryId, name);
        // setInterestPriority rolls the mark back and sets the store error when the write fails.
        else setPriority(next).catch(() => {});
      }}
    />
  );
}

/** One artist's genres, Spotify logo row and links, or one line that says there are none. */
function ArtistDetails({ artist }: { artist: Artist }) {
  const styles = useStyles();
  const attribution = spotifyAttributionFor([artist]);
  // The logo row already opens the artist's Spotify page.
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
      {attribution ? <SpotifyAttribution href={attribution.href} /> : null}
      {links.length > 0 ? (
        <View style={styles.linkRow}>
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
 * The one artist sheet: each artist's photo, genres and links, plus the pick row for an announced
 * act. A lone artist billed under their own name shows it once, in the title row. Every artist name in the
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
  const onSetRoute = useSegments()[0] === 'set';
  const shown = useMemo(() => (target ? enrichArtistTarget(target, sets) : null), [target, sets]);
  // A billed name such as "X (Live)" differs from its one artist's name, so both show.
  const solo = shown && shown.artists.length === 1 && shown.artists[0]!.name === shown.title ? shown.artists[0]! : null;
  const title = shown ? (
    <Text style={[styles.title, solo && styles.titleBesideAvatar]} testID="artist-sheet-title" accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
      {shown.title}
    </Text>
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
          {shown.entryId ? (
            <View style={styles.sheetFooter}>
              <InterestPickRow entryId={shown.entryId} name={shown.title} />
            </View>
          ) : null}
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
  sheetFooter: { alignItems: 'flex-start' },
  artist: { flexDirection: 'row', gap: t.spacing[3], alignItems: 'flex-start' },
  artistBody: { flex: 1, gap: t.spacing[1] },
  artistName: { ...typeStyle('body', 600), color: t.colors.text.primary },
  linkRow: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[2] },
}));
