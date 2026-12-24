import { useEffect } from 'react';
import { View, Text, ScrollView, Share, AccessibilityInfo, useWindowDimensions } from 'react-native';
import AppPressable from './AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { useFestivalDataStore, useFestivalUIStore } from '@festie/shared/stores';
import {
  MAP_COPY,
  artistDisplayName,
  fmtStartsIn,
  locationPromptCopy,
  placeKindLine,
  placeShareText,
  placeWalkLine,
  resolveFestivalTimeZone,
  stageLineupDay,
  type Coord,
  type GeoState,
  type MapPlace,
} from '@festie/shared/utils';
import { stageNowNext } from '@festie/shared/utils/stageNowNext';
import { elevation } from '@festie/shared/tokens';
import { useTokens, useLargeText, makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useNow } from '../hooks/useNow';
import { SCHEDULE_HREF } from '../lib/dayOfRoutes';
import Button from './Button';

// Share and Close, 44 pt each, over the card's top right corner. An ended festival has Close only.
const HEAD_BUTTONS_WIDTH = 88;

interface MapPlaceCardProps {
  place: MapPlace;
  selfCoord: Coord | null;
  geoState: GeoState;
  onShowWay: () => void;
  /** Omitted when the map has no meeting-point flow (guests, admin editor). */
  onSetMeetingPoint?: (place: MapPlace) => void;
  /** The no-fix line's tap: the map starts or retries location. */
  onLocate: () => void;
  /** Set only when Settings is the way out (blocked permission, Location Services off). */
  onOpenSettings?: () => void;
  onClose: () => void;
}

/** The card a stage, amenity or meeting-point tap opens on the mobile map. */
export default function MapPlaceCard({
  place,
  selfCoord,
  geoState,
  onShowWay,
  onSetMeetingPoint,
  onLocate,
  onOpenSettings,
  onClose,
}: MapPlaceCardProps) {
  const t = useTokens();
  const styles = useStyles();
  const largeText = useLargeText();
  const router = useRouter();
  // Stages with no spot yet have nowhere to lead to, so their card has no more actions than on an ended festival.
  const readOnly = useFestivalReadOnly() || !!place.isGroup;
  const sets = useFestivalDataStore((s) => s.sets);
  const stageCount = useFestivalDataStore((s) => s.stages.length);
  const selectedDay = useFestivalUIStore((s) => s.selectedDay);
  const days = useFestivalDataStore((s) => s.days);
  const b2bSeparator = useFestivalDataStore((s) => s.currentFestival?.b2bSeparator);
  const timeZone = useFestivalDataStore((s) => resolveFestivalTimeZone(s.currentFestival));
  const nowMs = useNow(60_000);
  const playing =
    place.kind === 'stage' && !readOnly ? stageNowNext({ stageId: place.id, sets, days, nowMs, timeZone }) : null;
  const setRows: { id: string; line: string; when: string }[] = [];
  if (playing?.now) {
    const { set } = playing.now;
    setRows.push({ id: set.id, line: `Now: ${artistDisplayName(set, b2bSeparator)}`, when: '' });
  }
  if (playing?.next) {
    const { set, start } = playing.next;
    setRows.push({
      id: set.id,
      line: `Next: ${artistDisplayName(set, b2bSeparator)}`,
      when: `, ${fmtStartsIn(start, nowMs, timeZone)}`,
    });
  }
  // The lineup is the one thing left to do with a stage on an ended festival, or with stages that have no spot.
  const lineupDay =
    place.kind === 'stage' && readOnly ? stageLineupDay(place.memberIds ?? place.id, stageCount, sets, selectedDay) : null;
  const openStageSets = (day: number) => {
    const { clearScheduleFilters, setActiveStages, setSelectedDay } = useFestivalUIStore.getState();
    clearScheduleFilters(); // a saved search or My picks could leave the list empty
    setActiveStages(place.memberIds ?? [place.id]);
    setSelectedDay(day);
    onClose();
    router.navigate(SCHEDULE_HREF);
  };
  const walkLine = placeWalkLine(selfCoord, place);
  const stageSetsLabel = place.isGroup ? MAP_COPY.groupSets : MAP_COPY.stageSets;
  // An amenity is often named after its own kind ("Restrooms"); say it once.
  const kind = placeKindLine(place);

  // The card opens outside the screen reader's focus, so say what a marker tap opened. The walk line
  // is left out: it changes with every GPS fix and would re-announce.
  useEffect(() => {
    void AccessibilityInfo.announceForAccessibility([place.name, kind].filter(Boolean).join(', '));
  }, [place.name, kind]);

  const share = () => {
    Share.share({ message: placeShareText(place) }).catch((err: unknown) => console.warn('MapPlaceCard share', err));
  };

  // Cap the card at 45% of the screen so a long name or large type scrolls instead of covering the map.
  const { height: windowHeight } = useWindowDimensions();
  return (
    <View style={[styles.card, { maxHeight: windowHeight * 0.45 }]}>
      <ScrollView contentContainerStyle={styles.body} bounces={false}>
      <View style={styles.head}>
        <Text
          // A short head would let the first row or the location prompt slide under the icons.
          style={[
            styles.title,
            (setRows.length > 0 || !kind) && styles.titleClearsButtons,
            lineupDay !== null && styles.titleClearsButtons,
            readOnly && styles.clearsCloseOnly,
          ]}
          // A group's names are all the card has to say, so none may be cut; the card scrolls.
          numberOfLines={place.isGroup ? undefined : 3}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          accessibilityRole="header"
          accessibilityLabel={place.name}
        >
          {place.name}
        </Text>
        {/* The link does not say why a group has no Show the way, so its kind line stays above it. */}
        {place.isGroup && lineupDay !== null ? (
          <Text style={[styles.kind, styles.clearsCloseOnly]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {kind}
          </Text>
        ) : null}
        {setRows.length ? (
          setRows.map((row) => (
            <AppPressable
              key={row.id}
              onPress={() => router.push(`/set/${row.id}`)}
              style={styles.setRow}
              accessibilityRole="button"
              accessibilityLabel={row.line + row.when}
            >
              <View style={largeText ? styles.setLabelStacked : styles.setLabel}>
                <Text style={styles.setText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {row.line}
                </Text>
                {/* Apart from the name, so a long artist is what gets cut, never the time. */}
                {row.when ? (
                  <Text style={styles.setWhen} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {largeText ? row.when.slice(2) : row.when}
                  </Text>
                ) : null}
              </View>
              <Ionicons name="chevron-forward" size={t.iconSize.xs} color={t.colors.text.muted} />
            </AppPressable>
          ))
        ) : lineupDay !== null ? (
          <AppPressable
            onPress={() => openStageSets(lineupDay)}
            style={styles.setRow}
            accessibilityRole="button"
            accessibilityLabel={stageSetsLabel}
          >
            <Text style={styles.setText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {stageSetsLabel}
            </Text>
            <Ionicons name="chevron-forward" size={t.iconSize.xs} color={t.colors.text.muted} />
          </AppPressable>
        ) : kind ? (
          <Text style={[styles.kind, readOnly && styles.clearsCloseOnly]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {kind}
          </Text>
        ) : null}
        {readOnly ? null : walkLine ? (
          <Text style={styles.walk} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {walkLine}
          </Text>
        ) : geoState === 'idle' || geoState === 'on' ? null : (
          // 'idle' has no line: Show the way asks for location itself.
          <AppPressable
            // A soft deny can still be re-prompted; only a hard block or services off needs Settings.
            onPress={geoState === 'denied' && onOpenSettings ? onOpenSettings : onLocate}
            accessibilityRole="button" style={styles.locate}>
            <Text style={styles.locateText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {locationPromptCopy(geoState)}
            </Text>
          </AppPressable>
        )}
        <View style={styles.headButtons}>
          {readOnly ? null : (
            <AppPressable
              borderless
              onPress={share}
              style={styles.iconButton}
              accessibilityRole="button"
              accessibilityLabel={MAP_COPY.share}
            >
              <Ionicons name="share-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
            </AppPressable>
          )}
          <AppPressable
            borderless
            onPress={onClose}
            style={styles.iconButton}
            accessibilityRole="button"
            accessibilityLabel={MAP_COPY.close}
          >
            <Ionicons name="close" size={t.iconSize.md} color={t.colors.text.muted} />
          </AppPressable>
        </View>
      </View>
      {readOnly ? null : (
        <View style={styles.actions}>
          <Button
            label={MAP_COPY.showWay}
            size="sm"
            icon="navigate"
            onPress={onShowWay}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          />
          {onSetMeetingPoint && place.kind !== 'meeting-point' ? (
            <Button
              label={MAP_COPY.setMeetingPoint}
              size="sm"
              variant="utility"
              onPress={() => onSetMeetingPoint(place)}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            />
          ) : null}
        </View>
      )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  // The padding is inside the scroll content, so the icon buttons' negative offset is not clipped.
  body: {
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
  },
  card: {
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.elevated,
    ...elevation.high,
  },
  head: {
    gap: 2,
  },
  title: {
    ...typeStyle('body', 700),
    color: t.colors.text.primary,
    paddingRight: HEAD_BUTTONS_WIDTH,
  },
  titleClearsButtons: {
    minHeight: 44 - t.spacing[2],
  },
  kind: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    paddingRight: HEAD_BUTTONS_WIDTH,
  },
  clearsCloseOnly: {
    paddingRight: 44,
  },
  setRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
  },
  setLabel: {
    flexDirection: 'row',
    flexShrink: 1,
  },
  setLabelStacked: {
    flexShrink: 1,
  },
  setText: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  setWhen: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  walk: {
    ...typeStyle('caption', 600),
    color: t.colors.text.primary,
  },
  locate: {
    minHeight: 44,
    justifyContent: 'center',
  },
  locateText: {
    ...typeStyle('caption', 600),
    color: t.colors.accent.aqua,
  },
  headButtons: {
    position: 'absolute',
    top: -t.spacing[2],
    right: -t.spacing[2],
    flexDirection: 'row',
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
}));
