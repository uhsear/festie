import { View, Text, type HostInstance } from 'react-native';
import AppPressable from '../../AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { type SetEngagementMap } from '@festie/shared/services';
import SectionLabel from '../../SectionLabel';
import {
  LabeledTextInput,
  ModalSelect,
  DateField,
  TimeField,
  type SelectOption,
} from '..';
import { FieldError } from '../AdminFields';
import { useTokens } from '../../../hooks/useTokens';
import { type SetRow, type FormState } from '../../../app/admin/festivalEditState';
import { filterLineup, setEngagementLabel, startsAfterMidnight } from '@festie/shared/utils';
import type { Dispatch, ReactElement, SetStateAction } from 'react';
import { useStyles } from './styles';

interface FestivalDaysSectionProps {
  addDay: () => void;
  addSet: (dayId: string) => void;
  /** Ref callback factory: registers a block so an issue row can scroll to it. */
  blockRef: (key: string) => (el: HostInstance | null) => void;
  artistInputs: (dayId: string, s: SetRow, artistError: string | null) => ReactElement;
  changes: { total: number; changedSetIds: Set<string>; newSetIds: Set<string>; };
  engagement: SetEngagementMap | null;
  engagementError: boolean;
  expandedDays: Set<string>;
  fieldIssuesOf: (keys: string[], fields: string[]) => string | null;
  filter: string;
  form: FormState;
  issuesByKey: Map<string, string[]>;
  removeDay: (dayId: string) => void;
  readOnly?: boolean;
  removeSet: (dayId: string, setId: string) => void;
  setDayField: (dayId: string, field: "label" | "date", value: string) => void;
  setFilter: Dispatch<SetStateAction<string>>;
  setKeys: (s: SetRow, dayIndex: number, setIndex: number) => string[];
  setSetField: (dayId: string, setId: string, field: keyof SetRow, value: string) => void;
  setShiftDayId: Dispatch<SetStateAction<string | null>>;
  stageOptions: SelectOption[];
  toggleDay: (dayId: string) => void;
}

export default function FestivalDaysSection({
  addDay,
  addSet,
  artistInputs,
  blockRef,
  changes,
  engagement,
  engagementError,
  expandedDays,
  fieldIssuesOf,
  filter,
  form,
  issuesByKey,
  readOnly = false,
  removeDay,
  removeSet,
  setDayField,
  setFilter,
  setKeys,
  setSetField,
  setShiftDayId,
  stageOptions,
  toggleDay,
}: FestivalDaysSectionProps) {
  const styles = useStyles();
  const t = useTokens();
  return (
    <>
      <SectionLabel>Days &amp; artists</SectionLabel>
      <View style={styles.card}>
        {engagementError ? <Text style={styles.emptyHint}>Couldn't load pick counts.</Text> : null}
        <LabeledTextInput
          label="Filter"
          value={filter}
          onChangeText={setFilter}
          placeholder="Artist or stage"
          autoCapitalize="none"
        />
        {form.days.length === 0 ? (
          <Text style={styles.emptyHint}>No days yet. Add one below.</Text>
        ) : (
          form.days.map((day, dayIndex) => {
            const visibleSets = filterLineup(day.sets, form.stages, filter);
            const filterForcesOpen = filter.trim() !== '' && visibleSets.length > 0;
            const isExpanded = expandedDays.has(day.id) || filterForcesOpen;
            const dayName = day.label.trim() || `day ${dayIndex + 1}`;
            const dayChanged = day.sets.filter((s) => changes.newSetIds.has(s.id) || changes.changedSetIds.has(s.id)).length;
            return (
              <View key={day.id} ref={blockRef(`day:${day.id}`)} collapsable={false} style={styles.dayBlock}>
                <View style={styles.dayHeader}>
                  <AppPressable
                    onPress={() => toggleDay(day.id)}
                    disabled={filterForcesOpen}
                    style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.spacing[2], minHeight: 44 }}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`${isExpanded ? 'Collapse' : 'Expand'} ${dayName}${dayChanged > 0 ? `, ${dayChanged} changed` : ''}`}
                    accessibilityState={{ expanded: isExpanded, disabled: filterForcesOpen }}
                  >
                    <Ionicons
                      name={isExpanded ? 'chevron-down' : 'chevron-forward'}
                      size={t.iconSize.md}
                      color={t.colors.text.secondary}
                    />
                    <Text style={styles.dayTitle} numberOfLines={1}>
                      {day.label || 'Untitled day'}
                    </Text>
                    <Text style={styles.dayCount}>
                      {day.sets.length} {day.sets.length === 1 ? 'artist' : 'artists'}
                    </Text>
                    {dayChanged > 0 ? <Text style={styles.changeCaption}>{dayChanged} changed</Text> : null}
                  </AppPressable>
                  {readOnly ? null : (
                    <AppPressable
                      onPress={() => removeDay(day.id)}
                      style={styles.removeBtn}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${day.label || 'day'}`}
                    >
                      <Ionicons name="trash-outline" size={t.iconSize.sm} color={t.colors.accent.coral} />
                    </AppPressable>
                  )}
                </View>

                {isExpanded ? (
                  <View style={styles.dayBody}>
                    <LabeledTextInput
                      fieldRef={blockRef(`day:${day.id}:label`)}
                      label="Label"
                      accessibilityLabel={`Label for ${dayName}`}
                      value={day.label}
                      onChangeText={(v) => setDayField(day.id, 'label', v)}
                      placeholder="Day 1 / Friday"
                      autoCapitalize="words"
                      editable={!readOnly}
                    />
                    <DateField
                      fieldRef={blockRef(`day:${day.id}:date`)}
                      label="Date"
                      accessibilityLabel={`Date for ${dayName}`}
                      value={day.date}
                      onChangeText={(v) => setDayField(day.id, 'date', v)}
                      editable={!readOnly}
                    />

                    {day.sets.length === 0 ? (
                      <Text style={styles.emptyHint}>No artists yet. Add one below.</Text>
                    ) : visibleSets.length === 0 ? (
                      <Text style={styles.emptyHint}>No sets match &quot;{filter.trim()}&quot;.</Text>
                    ) : (
                      visibleSets.map((s) => {
                        const keys = setKeys(s, dayIndex, day.sets.indexOf(s));
                        const isNew = changes.newSetIds.has(s.id);
                        const isChanged = changes.changedSetIds.has(s.id);
                        const stageError = fieldIssuesOf(keys, ['stageId']);
                        const timeError = fieldIssuesOf(keys, ['startTime', 'endTime']);
                        const setName = s.artist.trim() || `set ${day.sets.indexOf(s) + 1} of ${dayName}`;
                        return (
                        <View
                          key={s.id}
                          ref={blockRef(`set:${s.id}`)}
                          collapsable={false}
                          style={[
                            styles.setBlock,
                            (isNew || isChanged) && styles.setBlockChanged,
                            keys.some((k) => issuesByKey.has(k)) && styles.blockError,
                          ]}
                        >
                          <View style={styles.setHeader}>
                            <Text style={styles.setHeaderText} numberOfLines={1}>
                              {s.artist.trim() || 'Artist set'}
                              {isNew || isChanged ? (
                                <Text style={styles.changeCaption}>{isNew ? '  New' : '  Changed'}</Text>
                              ) : null}
                            </Text>
                            {readOnly ? null : (
                              <AppPressable
                                onPress={() => removeSet(day.id, s.id)}
                                style={styles.removeBtn}
                                activeOpacity={0.7}
                                accessibilityRole="button"
                                accessibilityLabel={s.artist ? `Remove ${s.artist}` : `Remove artist set ${day.sets.indexOf(s) + 1}`}
                              >
                                <Ionicons name="close" size={t.iconSize.sm} color={t.colors.accent.coral} />
                              </AppPressable>
                            )}
                          </View>
                          {engagement ? (
                            <Text style={styles.emptyHint}>
                              {setEngagementLabel(engagement[s.id] ?? { picks: 0, reminders: 0 })}
                            </Text>
                          ) : null}
                          {artistInputs(day.id, s, fieldIssuesOf(keys, ['artist']))}
                          <ModalSelect
                            fieldRef={blockRef(`set:${s.id}:stageId`)}
                            label="Stage"
                            accessibilityLabel={`Stage for ${setName}`}
                            value={s.stageId || null}
                            options={stageOptions}
                            onSelect={(v) => setSetField(day.id, s.id, 'stageId', v)}
                            placeholder="Choose a stage"
                            disabled={readOnly}
                          />
                          {stageError ? <FieldError message={stageError} /> : null}
                          <View style={styles.datePair}>
                            <View style={styles.flex}>
                              <TimeField
                                fieldRef={blockRef(`set:${s.id}:startTime`)}
                                label="Start"
                                accessibilityLabel={`Start time for ${setName}`}
                                value={s.startTime}
                                onChangeText={(v) => setSetField(day.id, s.id, 'startTime', v)}
                                editable={!readOnly}
                                hint={
                                  startsAfterMidnight(s.startTime)
                                    ? `After midnight. Shows as part of ${day.label.trim() || "this day's"} night.`
                                    : undefined
                                }
                              />
                            </View>
                            <View style={styles.flex}>
                              <TimeField
                                fieldRef={blockRef(`set:${s.id}:endTime`)}
                                label="End"
                                accessibilityLabel={`End time for ${setName}`}
                                value={s.endTime}
                                onChangeText={(v) => setSetField(day.id, s.id, 'endTime', v)}
                                editable={!readOnly}
                              />
                            </View>
                          </View>
                          {timeError ? <FieldError message={timeError} /> : null}
                        </View>
                        );
                      })
                    )}
                    {readOnly ? null : (
                      <>
                        <AppPressable
                          onPress={() => setShiftDayId(day.id)}
                          style={styles.toolBtn}
                          activeOpacity={0.7}
                          accessibilityRole="button"
                          accessibilityLabel={`Shift times for ${day.label || 'this day'}`}
                        >
                          <Ionicons name="time-outline" size={t.iconSize.md} color={t.colors.accent.aqua} />
                          <Text style={styles.toolBtnText}>Shift times</Text>
                        </AppPressable>
                        <AppPressable
                          onPress={() => addSet(day.id)}
                          style={styles.addBtn}
                          activeOpacity={0.7}
                          accessibilityRole="button"
                          accessibilityLabel={`Add artist to ${dayName}`}
                        >
                          <Ionicons name="add" size={t.iconSize.md} color={t.colors.accent.aqua} />
                          <Text style={styles.addBtnText}>Add artist</Text>
                        </AppPressable>
                      </>
                    )}
                  </View>
                ) : null}
              </View>
            );
          })
        )}
        {readOnly ? null : (
          <AppPressable
            onPress={addDay}
            style={styles.addBtn}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Add day"
          >
            <Ionicons name="add" size={t.iconSize.md} color={t.colors.accent.aqua} />
            <Text style={styles.addBtnText}>Add day</Text>
          </AppPressable>
        )}
      </View>
    </>
  );
}
