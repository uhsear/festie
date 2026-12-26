import { View, Text } from 'react-native';
import AppPressable from '../../AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { zoneCount, ZONE_PALETTE, type ArmedTarget, type farMapPoints, type MapZone, type Vertex } from '@festie/shared/utils';
import type { FestivalMapConfig } from '@festie/shared/types';
import SectionLabel from '../../SectionLabel';
import { LabeledTextInput } from '..';
import { useTokens } from '../../../hooks/useTokens';
import type { Dispatch, SetStateAction } from 'react';
import CoordinateField from './CoordinateField';
import FarPointNote from './FarPointNote';
import NameInput from './NameInput';
import { useStyles } from './styles';

interface ZonesSectionProps {
  applyCoordinate: (coord: { latitude: number; longitude: number }) => void;
  armMoveZone: (zoneId: string) => void;
  armed: ArmedTarget;
  cancelZone: () => void;
  draftVertices: Vertex[];
  /** The zones, and the first point being drawn, that lie far from the site. */
  far: Pick<ReturnType<typeof farMapPoints>, 'byId' | 'draft'>;
  onSwapVertex: (index: number, coord: Vertex) => void;
  finishZone: () => void;
  isDrawingZone: boolean;
  mapConfig: FestivalMapConfig | null;
  placedZones: MapZone[];
  removeZoneById: (zoneId: string) => void;
  renameZoneById: (zoneId: string, label: string) => void;
  setZoneColor: Dispatch<SetStateAction<string>>;
  setZoneLabel: Dispatch<SetStateAction<string>>;
  startZone: () => void;
  undoVertex: () => void;
  zoneColor: string;
  zoneLabel: string;
}

const zoneName = (z: MapZone) => z.label.trim() || 'zone';

export default function ZonesSection({
  applyCoordinate,
  armMoveZone,
  armed,
  cancelZone,
  draftVertices,
  far,
  onSwapVertex,
  finishZone,
  isDrawingZone,
  mapConfig,
  placedZones,
  removeZoneById,
  renameZoneById,
  setZoneColor,
  setZoneLabel,
  startZone,
  undoVertex,
  zoneColor,
  zoneLabel,
}: ZonesSectionProps) {
  const styles = useStyles();
  const t = useTokens();
  return (
    <>
      <SectionLabel>Zones</SectionLabel>
      <View style={styles.card}>
        <Text style={styles.emptyHint}>
          Pick a color, name the area, then tap the map or type coordinates to drop points. Finish with 3 or more.{' '}
          {zoneCount(mapConfig)} drawn.
        </Text>
        <LabeledTextInput
          label="Zone name"
          value={zoneLabel}
          onChangeText={setZoneLabel}
          placeholder="e.g. Camping, VIP, No-go"
          autoCapitalize="sentences"
          hint="Shown as the zone's label tag."
        />
        <View style={styles.palette}>
          {ZONE_PALETTE.map((preset) => {
            const selected = zoneColor === preset.color;
            return (
              <AppPressable
                key={preset.color}
                onPress={() => {
                  setZoneColor(preset.color);
                  if (!zoneLabel.trim()) setZoneLabel(preset.label);
                }}
                style={[styles.paletteItem, selected ? { borderColor: preset.color, borderWidth: 2 } : null]}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Use ${preset.label} color`}
              >
                <View style={[styles.zoneSwatch, { backgroundColor: preset.color }]} />
                <Text style={styles.paletteLabel} numberOfLines={1}>
                  {preset.label}
                </Text>
              </AppPressable>
            );
          })}
        </View>

        {isDrawingZone ? (
          <View style={styles.zoneControls}>
            <Text style={styles.zonePointCount}>
              {draftVertices.length} {draftVertices.length === 1 ? 'point' : 'points'}
            </Text>
            <AppPressable
              onPress={undoVertex}
              disabled={draftVertices.length === 0}
              style={[styles.zoneBtn, draftVertices.length === 0 ? styles.btnDisabled : null]}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Undo last zone point"
            >
              <Text style={styles.zoneBtnText}>Undo</Text>
            </AppPressable>
            <AppPressable
              onPress={finishZone}
              disabled={draftVertices.length < 3}
              style={[styles.zoneBtnPrimary, draftVertices.length < 3 ? styles.zoneBtnPrimaryDisabled : null]}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Finish zone"
            >
              <Text style={[styles.zoneBtnPrimaryText, draftVertices.length < 3 ? styles.zoneBtnPrimaryTextDisabled : null]}>Finish</Text>
            </AppPressable>
            <AppPressable
              onPress={cancelZone}
              style={styles.zoneBtnDanger}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Cancel drawing this zone"
            >
              <Text style={styles.zoneBtnDangerText}>Cancel</Text>
            </AppPressable>
          </View>
        ) : (
          <AppPressable
            onPress={startZone}
            style={[styles.armBtn, styles.zoneStartBtn]}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Draw a zone"
          >
            <Text style={styles.armBtnText}>Draw a zone</Text>
          </AppPressable>
        )}
        {isDrawingZone ? <FarPointNote far={far.draft} onSwap={(coord) => onSwapVertex(far.draft!.index, coord)} /> : null}
        {isDrawingZone ? <CoordinateField label="Add point by coordinates" onApply={applyCoordinate} /> : null}

        {placedZones.length > 0 ? (
          <View style={styles.placedList}>
            {placedZones.map((z) => {
              const moving = armed?.kind === 'move-zone' && armed.id === z.id;
              return (
              <View key={z.id}>
              <View style={styles.placedRow}>
                <View style={[styles.zoneSwatch, { backgroundColor: z.color }]} />
                <NameInput label={zoneName(z)} value={z.label} onCommit={(v) => renameZoneById(z.id, v)} />
                <AppPressable
                  onPress={() => armMoveZone(z.id)}
                  style={styles.moveBtn}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={{ selected: armed?.kind === 'move-zone' && armed.id === z.id }}
                  accessibilityLabel={`${moving ? 'Cancel moving' : 'Move'} ${zoneName(z)}`}
                >
                  <Text style={styles.armBtnText}>{moving ? 'Cancel' : 'Move'}</Text>
                </AppPressable>
                <AppPressable
                  onPress={() => removeZoneById(z.id)}
                  style={styles.miniBtn}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${zoneName(z)}`}
                >
                  <Ionicons name="close" size={t.iconSize.sm} color={t.colors.accent.coral} />
                </AppPressable>
              </View>
              <FarPointNote far={far.byId[z.id]} />
              {moving ? <CoordinateField label={`Move ${zoneName(z)} by coordinates`} onApply={applyCoordinate} /> : null}
              </View>
              );
            })}
          </View>
        ) : null}
      </View>
    </>
  );
}
