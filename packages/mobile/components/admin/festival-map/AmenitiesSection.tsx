import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  amenityGlyph,
  amenityCount,
  AMENITY_PALETTE,
  humanizeAmenityType,
  type ArmedTarget,
  type FarPoint,
  type Vertex,
} from '@festie/shared/utils';
import { useUIStore } from '@festie/shared/stores';
import type { AmenityType, FestivalMapConfig } from '@festie/shared/types';
import AmenityIcon from '../../AmenityIcon';
import AppPressable from '../../AppPressable';
import SectionLabel from '../../SectionLabel';
import { LabeledTextInput } from '..';
import { useTokens } from '../../../hooks/useTokens';
import type { Dispatch, SetStateAction } from 'react';
import CoordinateField from './CoordinateField';
import FarPointNote from './FarPointNote';
import NameInput from './NameInput';
import { useStyles } from './styles';

interface AmenitiesSectionProps {
  applyCoordinate: (coord: { latitude: number; longitude: number }) => void;
  amenityFeatures: { type: "Feature"; geometry: { type: "Point"; coordinates: [number, number]; }; properties: { id: string; amenityType: AmenityType; label: string; }; }[];
  amenityLabel: string;
  armAmenity: (amenityType: AmenityType) => void;
  armMoveAmenity: (amenityId: string) => void;
  armed: ArmedTarget;
  /** The amenities that lie far from the site, by id. */
  far: Record<string, FarPoint>;
  onSwap: (amenityId: string, coord: Vertex) => void;
  mapConfig: FestivalMapConfig | null;
  removeAmenityById: (amenityId: string) => void;
  renameAmenityById: (amenityId: string, label: string) => void;
  setAmenityLabel: Dispatch<SetStateAction<string>>;
}

export default function AmenitiesSection({
  applyCoordinate,
  amenityFeatures,
  amenityLabel,
  armAmenity,
  armMoveAmenity,
  armed,
  far,
  onSwap,
  mapConfig,
  removeAmenityById,
  renameAmenityById,
  setAmenityLabel,
}: AmenitiesSectionProps) {
  const styles = useStyles();
  const t = useTokens();
  const theme = useUIStore((s) => s.theme);
  return (
    <>
      <SectionLabel>Amenities</SectionLabel>
      <View style={styles.card}>
        <Text style={styles.emptyHint}>
          Pick a type, optionally name it, then tap the map or type coordinates to drop it. {amenityCount(mapConfig)} placed.
        </Text>
        <LabeledTextInput
          label="Label (optional)"
          value={amenityLabel}
          onChangeText={setAmenityLabel}
          placeholder="e.g. North water station"
          autoCapitalize="sentences"
          hint="Used for the marker's popup. Blank uses the type name."
        />
        <View style={styles.palette}>
          {AMENITY_PALETTE.map((type) => {
            const { color } = amenityGlyph(type, theme);
            const isArmed = armed?.kind === 'amenity' && armed.amenityType === type;
            return (
              <AppPressable
                key={type}
                onPress={() => armAmenity(type)}
                style={[styles.paletteItem, isArmed ? { borderColor: color, borderWidth: 2 } : null]}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected: isArmed }}
                accessibilityLabel={`${isArmed ? 'Cancel placing' : 'Place'} ${humanizeAmenityType(type)}`}
              >
                <View style={[styles.paletteGlyph, { backgroundColor: color }]}>
                  <AmenityIcon type={type} size={t.iconSize.compact} color={t.colors.text.onLightAccent} />
                </View>
                <Text style={styles.paletteLabel} numberOfLines={1}>
                  {humanizeAmenityType(type)}
                </Text>
              </AppPressable>
            );
          })}
        </View>

        {armed?.kind === 'amenity' ? (
          <CoordinateField label="Place by coordinates" onApply={applyCoordinate} />
        ) : null}

        {/* Placed amenities list (remove individual markers). */}
        {amenityFeatures.length > 0 ? (
          <View style={styles.placedList}>
            {amenityFeatures.map((f) => {
              const { color } = amenityGlyph(f.properties.amenityType, theme);
              // A cleared label would leave "Move " and "Remove " with no name.
              const name = f.properties.label.trim() || humanizeAmenityType(f.properties.amenityType);
              const moving = armed?.kind === 'move-amenity' && armed.id === f.properties.id;
              return (
                <View key={f.properties.id}>
                <View style={styles.placedRow}>
                  <View style={[styles.placedGlyph, { backgroundColor: color }]}>
                    <AmenityIcon
                      type={f.properties.amenityType}
                      size={t.iconSize.compact}
                      color={t.colors.text.onLightAccent}
                    />
                  </View>
                  <NameInput
                    label={name}
                    value={f.properties.label}
                    onCommit={(v) => renameAmenityById(f.properties.id, v)}
                  />
                  <AppPressable
                    onPress={() => armMoveAmenity(f.properties.id)}
                    style={styles.moveBtn}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ selected: moving }}
                    accessibilityLabel={`${moving ? 'Cancel moving' : 'Move'} ${name}`}
                  >
                    <Text style={styles.armBtnText}>{moving ? 'Cancel' : 'Move'}</Text>
                  </AppPressable>
                  <AppPressable
                    onPress={() => removeAmenityById(f.properties.id)}
                    style={styles.miniBtn}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${name}`}
                  >
                    <Ionicons name="close" size={t.iconSize.sm} color={t.colors.accent.coral} />
                  </AppPressable>
                </View>
                <FarPointNote far={far[f.properties.id]} onSwap={(coord) => onSwap(f.properties.id, coord)} />
                {moving ? <CoordinateField label={`Move ${name} by coordinates`} onApply={applyCoordinate} /> : null}
                </View>
              );
            })}
          </View>
        ) : null}
      </View>
    </>
  );
}
