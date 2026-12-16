import { View, Text, type HostInstance } from 'react-native';
import AppPressable from '../../AppPressable';
import { Ionicons } from '@expo/vector-icons';
import SectionLabel from '../../SectionLabel';
import { LabeledTextInput, HexColorField } from '..';
import { useTokens } from '../../../hooks/useTokens';
import { type StageRow, type FormState } from '../../../app/admin/festivalEditState';
import { amenityCount } from '@festie/shared/utils';
import { useStyles } from './styles';

/** True when a stage row carries a finite lat/lng pin. */
function stageIsPinned(s: StageRow): boolean {
  return typeof s.latitude === 'number' && typeof s.longitude === 'number';
}

interface FestivalStagesSectionProps {
  addStage: () => void;
  /** Ref callback factory: registers a block so an issue row can scroll to it. */
  blockRef: (key: string) => (el: HostInstance | null) => void;
  editingId: string | null;
  fieldIssuesOf: (keys: string[], fields: string[]) => string | null;
  form: FormState;
  goToMapEditor: (stageId?: string) => void;
  issuesByKey: Map<string, string[]>;
  readOnly?: boolean;
  removeStage: (stageId: string) => void;
  setStageField: (stageId: string, field: "name" | "color", value: string) => void;
  stageKeys: (stage: StageRow, index: number) => string[];
}

export default function FestivalStagesSection({
  addStage,
  blockRef,
  editingId,
  fieldIssuesOf,
  form,
  goToMapEditor,
  issuesByKey,
  readOnly = false,
  removeStage,
  setStageField,
  stageKeys,
}: FestivalStagesSectionProps) {
  const styles = useStyles();
  const t = useTokens();
  return (
    <>
      <SectionLabel>Stages</SectionLabel>
      <View style={styles.card}>
        {form.stages.length === 0 ? (
          <Text style={styles.emptyHint}>No stages yet. Add one below.</Text>
        ) : (
          form.stages.map((stage, stageIndex) => (
            <View
              key={stage.id}
              ref={blockRef(`stage:${stage.id}`)}
              collapsable={false}
              style={[styles.stageBlock, stageKeys(stage, stageIndex).some((k) => issuesByKey.has(k)) && styles.blockError]}
            >
              <View style={styles.stageHeader}>
                <Text style={styles.stageHeaderText}>Stage</Text>
                {readOnly ? null : (
                  <AppPressable
                    onPress={() => removeStage(stage.id)}
                    style={styles.removeBtn}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${stage.name || 'stage'}`}
                  >
                    <Ionicons name="trash-outline" size={t.iconSize.sm} color={t.colors.accent.coral} />
                    <Text style={styles.removeBtnText}>Remove</Text>
                  </AppPressable>
                )}
              </View>
              <LabeledTextInput
                fieldRef={blockRef(`stage:${stage.id}:name`)}
                label="Name"
                accessibilityLabel={`Name for stage ${stageIndex + 1}${stage.name.trim() ? `: ${stage.name.trim()}` : ''}`}
                value={stage.name}
                onChangeText={(v) => setStageField(stage.id, 'name', v)}
                placeholder="Main Stage"
                autoCapitalize="words"
                editable={!readOnly}
                error={fieldIssuesOf(stageKeys(stage, stageIndex), ['name'])}
              />
              <HexColorField
                label="Color"
                accessibilityLabel={`Color for ${stage.name.trim() || `stage ${stageIndex + 1}`}`}
                value={stage.color}
                onChangeText={(v) => setStageField(stage.id, 'color', v)}
                editable={!readOnly}
              />
              {/* Pin status. Locations are AUTHORED on the map editor (it has
                  the actual map); here we only surface whether this stage is
                  pinned and link across to set/move it. */}
              <View style={styles.locationRow}>
                <Ionicons
                  name={stageIsPinned(stage) ? 'location' : 'location-outline'}
                  size={t.iconSize.sm}
                  color={stageIsPinned(stage) ? t.colors.accent.aqua : t.colors.text.muted}
                />
                <Text style={styles.locationText} numberOfLines={2}>
                  {stageIsPinned(stage)
                    ? `Pinned · ${stage.latitude!.toFixed(5)}, ${stage.longitude!.toFixed(5)}`
                    : 'No location pinned'}
                </Text>
                {editingId && !readOnly ? (
                  <AppPressable
                    onPress={() => goToMapEditor(stage.id)}
                    style={styles.locationBtn}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`Set location for ${stage.name || 'stage'} on the map`}
                  >
                    <Text style={styles.locationBtnText}>{stageIsPinned(stage) ? 'Move' : 'Set location'}</Text>
                  </AppPressable>
                ) : null}
              </View>
            </View>
          ))
        )}
        {readOnly ? null : (
          <AppPressable
            onPress={addStage}
            style={styles.addBtn}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Add stage"
          >
            <Ionicons name="add" size={t.iconSize.md} color={t.colors.accent.aqua} />
            <Text style={styles.addBtnText}>Add stage</Text>
          </AppPressable>
        )}
        {/* Map editor link (edit only — the map screen loads the festival by
            id and persists stage pins + amenities itself). */}
        {editingId ? (
          <AppPressable
            onPress={() => goToMapEditor()}
            style={styles.toolBtn}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Edit festival map"
          >
            <Ionicons name="map-outline" size={t.iconSize.md} color={t.colors.accent.aqua} />
            <Text style={styles.toolBtnText}>
              Edit map{amenityCount(form.mapConfig) > 0 ? ` · ${amenityCount(form.mapConfig)} amenities` : ''}
            </Text>
          </AppPressable>
        ) : null}
      </View>
    </>
  );
}
