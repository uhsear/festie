import { useEffect } from 'react';
import { View, Text, AccessibilityInfo } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  humanizeAmenityType,
  SITEPLAN_CORNER_LABELS,
  SITEPLAN_CORNER_COUNT,
  type MapZone,
} from '@festie/shared/utils';
import type { AmenityType, Festival, Stage } from '@festie/shared/types';
import OfflineMap from '../../OfflineMap';
import type { AuthoringMode } from '../../../lib/webviewBridge';
import { useTokens } from '../../../hooks/useTokens';
import { useStyles } from './styles';
import type { ArmedTarget, StageEdit, Vertex } from './types';
import { zoneDrawHint } from './zoneDrawing';

interface MapAuthoringPaneProps {
  amenityFeatures: { type: "Feature"; geometry: { type: "Point"; coordinates: [number, number]; }; properties: { id: string; amenityType: AmenityType; label: string; }; }[];
  armed: ArmedTarget;
  /** Shrinks the map while a text field has the keyboard open. */
  compact?: boolean;
  authoringMode: AuthoringMode;
  draftCorners: Vertex[];
  draftPoints: Vertex[];
  draftVertices: Vertex[];
  handleMapPress: (coord: { latitude: number; longitude: number; }) => void;
  mapFestival: Festival & { stages?: Stage[]; };
  placedZones: MapZone[];
  stages: StageEdit[];
}

export default function MapAuthoringPane({
  amenityFeatures,
  armed,
  compact = false,
  authoringMode,
  draftCorners,
  draftPoints,
  draftVertices,
  handleMapPress,
  mapFestival,
  placedZones,
  stages,
}: MapAuthoringPaneProps) {
  const styles = useStyles();
  const t = useTokens();
  function armedHint(a: NonNullable<ArmedTarget>) {
    return a.kind === 'venue'
              ? 'Tap the map at the venue'
              : a.kind === 'move-amenity'
                ? `Tap the map where ${amenityFeatures.find((f) => f.properties.id === a.id)?.properties.label ?? 'it'} should go`
                : a.kind === 'move-zone'
                  ? `Tap the map where the center of ${placedZones.find((z) => z.id === a.id)?.label || 'the zone'} should go`
                  : a.kind === 'stage'
                    ? `Tap the map to set ${stages.find((s) => s.id === a.stageId)?.name || 'this stage'}’s location`
                    : a.kind === 'amenity'
                      ? `Tap the map to drop a ${humanizeAmenityType(a.amenityType)} marker`
                      : a.kind === 'siteplan'
                        ? draftCorners.length >= SITEPLAN_CORNER_COUNT
                          ? 'All 4 corners set. Apply them below'
                          : `Tap the ${SITEPLAN_CORNER_LABELS[draftCorners.length]} corner (${draftCorners.length}/${SITEPLAN_CORNER_COUNT})`
                        : zoneDrawHint(draftVertices.length);
  }
  const hint = armed ? armedHint(armed) : '';
  useEffect(() => {
    if (hint) AccessibilityInfo.announceForAccessibility(hint);
  }, [hint]);
  return (
    <View style={[styles.mapWrap, compact ? styles.mapWrapCompact : null]}>
      <OfflineMap
        meetingPoints={[]}
        festival={mapFestival}
        authoringMode={authoringMode}
        draftPoints={draftPoints}
        // Without a target the crew's "Add meeting point" pill would show here and do nothing.
        onMapPress={authoringMode === 'off' ? undefined : handleMapPress}
      />
      {armed ? (
        <View style={styles.armedBanner} pointerEvents="none">
          <Ionicons name="locate-outline" size={t.iconSize.compact} color={t.colors.text.onLightAccent} />
          <Text style={styles.armedBannerText}>
            {hint}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
