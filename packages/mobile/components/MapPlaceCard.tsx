import { useEffect } from 'react';
import { View, Text, ScrollView, Share, AccessibilityInfo, useWindowDimensions } from 'react-native';
import AppPressable from './AppPressable';
import { Ionicons } from '@expo/vector-icons';
import {
  MAP_COPY,
  locationPromptCopy,
  placeShareText,
  placeWalkLine,
  type Coord,
  type GeoState,
  type MapPlace,
} from '@festie/shared/utils';
import { elevation } from '@festie/shared/tokens';
import { useTokens, makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import Button from './Button';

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
  const walkLine = placeWalkLine(selfCoord, place);
  // An amenity is often named after its own kind ("Restrooms"); say it once.
  const kind =
    place.kindLabel.trim().toLowerCase() === place.name.trim().toLowerCase() ? null : place.kindLabel;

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
        {/* Plain sibling lines in one column, so a later line can slot in between. */}
        <View style={styles.lines}>
          <Text
            style={styles.title}
            numberOfLines={3}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            accessibilityRole="header"
            accessibilityLabel={place.name}
          >
            {place.name}
          </Text>
          {kind ? (
            <Text style={styles.kind} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {kind}
            </Text>
          ) : null}
          {walkLine ? (
            <Text style={styles.walk} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {walkLine}
            </Text>
          ) : (
            <AppPressable
              // A soft deny can still be re-prompted; only a hard block or services off needs Settings.
              onPress={geoState === 'denied' && onOpenSettings ? onOpenSettings : onLocate}
              accessibilityRole="button" style={styles.locate}>
              <Text style={styles.locateText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {locationPromptCopy(geoState)}
              </Text>
            </AppPressable>
          )}
        </View>
        <View style={styles.headButtons}>
          <AppPressable
            borderless
            onPress={share}
            style={styles.iconButton}
            accessibilityRole="button"
            accessibilityLabel={MAP_COPY.share}
          >
            <Ionicons name="share-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
          </AppPressable>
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
            variant="secondary"
            onPress={() => onSetMeetingPoint(place)}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          />
        ) : null}
      </View>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  body: {
    gap: t.spacing[2],
  },
  card: {
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.bg.elevated,
    ...elevation.high,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: t.spacing[2],
  },
  lines: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    ...typeStyle('body', 700),
    color: t.colors.text.primary,
  },
  kind: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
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
