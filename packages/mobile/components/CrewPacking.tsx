import { useEffect, useRef, useState } from 'react';
import type { ElementType } from 'react';
import { View, Text, TextInput, Pressable, AccessibilityInfo, Alert, BackHandler } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useCrewStore } from '@festie/shared/stores';
import { duration as motionDuration } from '@festie/shared/tokens';
import type { CrewPackingItem } from '@festie/shared/types';
import { PACKING_TEMPLATES } from '@festie/shared/constants';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { crewFormCopy } from '@festie/shared/utils/crewFormCopy';
import {
  isPending,
  memberDisplayName,
  packingClaim,
  packingClaimLine,
  QUEUED_WRITE_MESSAGE,
} from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useHaptics } from '../hooks/useHaptics';
import { useFormShown } from '../hooks/useFormShown';
import { useUndoableRemove } from '../hooks/useUndoableRemove';
import AppPressable from './AppPressable';
import EmptyState from './EmptyState';
import Button from './Button';
import CrewSyncMarker from './CrewSyncMarker';
import Avatar from './Avatar';
import CrewSectionPlaceholder from './CrewSectionPlaceholder';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface CrewPackingProps {
  crewId: string;
  currentUserId: string;
  isOwner: boolean;
  /** Called with the form's y offset when it opens, so the parent can scroll to it. */
  onFormShown?: (y: number) => void;
}

/**
 * Crew packing board (M2 logistics) — a shared "who's bringing what" checklist.
 * Offline-native: reads/writes go through the crewStore, so an item added with
 * no signal renders optimistically and reconciles when the queued POST replays
 * (same pattern as polls). "I'll bring it" claims an item (`brought_by` = current
 * user); only the claimer or the owner can release it, and only the claimer can
 * tick "Packed". Tapping a label renames it inline. The screen owns loading.
 */
export default function CrewPacking({ crewId, currentUserId, isOwner, onFormShown }: CrewPackingProps) {
  const t = useTokens();
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const haptics = useHaptics();

  const items = useCrewStore((s) => s.packingItems);
  const status = useCrewStore((s) => s.sectionStatus.packing);
  const loadPacking = useCrewStore((s) => s.loadPacking);
  const createPackingItem = useCrewStore((s) => s.createPackingItem);
  const updatePackingItem = useCrewStore((s) => s.updatePackingItem);
  const deletePackingItem = useCrewStore((s) => s.deletePackingItem);
  const addPackingItems = useCrewStore((s) => s.addPackingItems);
  const crewMembers = useCrewStore((s) => s.crewMembers);
  const activeCrew = useCrewStore((s) => s.activeCrew);
  const members = crewMembers.length ? crewMembers : (activeCrew?.members ?? []);

  const { hiddenIds, remove } = useUndoableRemove(
    (id) => deletePackingItem(crewId, id),
    "Couldn't remove the item. Try again.",
  );

  const readOnly = useFestivalReadOnly();
  const [showForm, setShowForm] = useState(false);
  const onFormLayout = useFormShown(showForm, onFormShown);
  const [label, setLabel] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [templateBusy, setTemplateBusy] = useState(false);

  const reset = () => {
    setLabel('');
    setShowForm(false);
  };

  const handleCreate = async () => {
    const l = label.trim();
    if (!l || createBusy) return;
    setCreateBusy(true);
    try {
      const created = await createPackingItem(crewId, { label: l });
      // Queued offline: the row shows "Not sent yet"; never celebrate it as sent.
      if (isPending(created)) AccessibilityInfo.announceForAccessibility(QUEUED_WRITE_MESSAGE);
      else haptics.success();
      reset();
    } catch {
      // Error surfaced via the crew store.
    } finally {
      setCreateBusy(false);
    }
  };

  const handleUpdate = async (item: CrewPackingItem, patch: Parameters<typeof updatePackingItem>[2]) => {
    if (busyId === item.id) return;
    haptics.select();
    setBusyId(item.id);
    try {
      await updatePackingItem(crewId, item.id, patch);
    } catch {
      // Error surfaced via the crew store.
    } finally {
      setBusyId(null);
    }
  };

  // The Android back key cancels a rename. The input's blur would otherwise save it.
  const cancelEditRef = useRef(false);
  useEffect(() => {
    if (!editingId) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      cancelEditRef.current = true;
      setEditingId(null);
      return true;
    });
    return () => sub.remove();
  }, [editingId]);

  const saveEdit = async (item: CrewPackingItem) => {
    if (cancelEditRef.current) {
      cancelEditRef.current = false;
      return;
    }
    const next = editText.trim();
    setEditingId(null);
    if (!next || next === item.label) return;
    await handleUpdate(item, { label: next });
  };

  const handleTemplate = async (items: readonly string[]) => {
    if (templateBusy) return;
    setTemplateBusy(true);
    try {
      const added = await addPackingItems(crewId, [...items]);
      if (added === 'queued') AccessibilityInfo.announceForAccessibility(QUEUED_WRITE_MESSAGE);
      else haptics.success();
    } catch {
      // Error surfaced via the crew store.
    } finally {
      setTemplateBusy(false);
    }
  };

  const handleDelete = (item: CrewPackingItem) => {
    haptics.tap();
    remove(item.id, item.label);
  };

  // A stray long-press must not drop an item from a shared list: confirm first.
  const confirmDelete = (item: CrewPackingItem) => {
    haptics.warning();
    Alert.alert('Remove item', `Remove "${item.label}" from the packing list?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => handleDelete(item) },
    ], { cancelable: true });
  };

  const canCreate = !!label.trim();
  const visibleItems = items.filter((i) => !hiddenIds.has(i.id));

  return (
    <View style={styles.container}>
      {readOnly ? (
        <Text style={styles.templateHint}>{crewFormCopy.readOnly}</Text>
      ) : showForm ? (
        <View style={styles.formBox} onLayout={onFormLayout}>
          <View style={styles.formHeader}>
            <Text style={styles.formTitle}>New item</Text>
            <AppPressable
              onPress={reset}
              style={styles.iconButton}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Cancel new packing item"
            >
              <Ionicons name="close" size={t.iconSize.action} color={t.colors.text.secondary} />
            </AppPressable>
          </View>
          <Text style={styles.fieldLabel}>Item</Text>
          <TextInput
            style={[styles.input, focused && styles.inputFocused]}
            placeholder="Tent, cooler, sunscreen…"
            placeholderTextColor={t.colors.text.placeholder}
            value={label}
            onChangeText={setLabel}
            maxLength={200}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            returnKeyType="done"
            onSubmitEditing={handleCreate}
            accessibilityLabel="Packing item label"
          />
          <Button
            label="Add"
            loading={createBusy}
            loadingLabel="Adding…"
            disabled={!canCreate}
            onPress={handleCreate}
            accessibilityLabel="Add packing item"
            accessibilityHint={canCreate ? undefined : crewFormCopy.packing.needsFields}
          />
          {!canCreate ? <Text style={styles.templateHint}>{crewFormCopy.packing.needsFields}</Text> : null}
        </View>
      ) : (
        <AppPressable
          style={styles.toggle}
          onPress={() => setShowForm(true)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Add packing item"
        >
          <Ionicons name="bag-add-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
          <Text style={styles.toggleText}>Add packing item</Text>
          <Ionicons name="add" size={t.iconSize.sm} color={t.colors.accent.aqua} />
        </AppPressable>
      )}

      {visibleItems.length === 0 && status !== 'loaded' ? (
        <CrewSectionPlaceholder
          status={status}
          noun="the packing list"
          onRetry={() => void loadPacking(crewId).catch(() => {})}
        />
      ) : visibleItems.length === 0 ? (
        <>
          <EmptyState
            illustration="emptyList"
            title="Nothing on the list yet"
            message="Add what your crew needs to bring, like a tent, a cooler or sunscreen."
          />
          {readOnly ? null : (
            <>
          <Text style={styles.templateHint}>Start from a list:</Text>
          <View style={styles.templateRow}>
            {PACKING_TEMPLATES.map((tpl) => (
              <AppPressable
                key={tpl.id}
                style={styles.templateButton}
                onPress={() => handleTemplate(tpl.items)}
                disabled={templateBusy}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={tpl.label}
              >
                <Text style={styles.templateButtonText}>{tpl.label}</Text>
              </AppPressable>
            ))}
          </View>
            </>
          )}
        </>
      ) : (
        visibleItems.map((item) => {
          const claim = packingClaim(item, currentUserId, isOwner);
          const pending = isPending(item);
          // A queued create has no server id yet, so it cannot be removed.
          const canRemove = !readOnly && !isPending(item) && (item.created_by === currentUserId || isOwner);
          // DC8: items fade/reflow in and out as the crew adds/claims/removes
          // them; gated on Reduce Motion (a plain View = instant).
          const motionProps = reduceMotion
            ? {}
            : {
                entering: FadeIn.duration(motionDuration.med),
                exiting: FadeOut.duration(motionDuration.fast),
                layout: LinearTransition.duration(motionDuration.med),
              };
          // R20 swipe-to-delete fallback: react-native-gesture-handler is a mobile dep
          // but this row does not use it, so the whole row is long-pressable (= delete
          // affordance) rather than a Gesture.Pan swipe. The trash button remains
          // the always-visible primary affordance, and the checkbox keeps its own
          // tap target — a long-press on the row body cannot collide with either.
          // Pressed coral dim is the feedback (no transform/spring; reduce-motion
          // is honoured via the gated layout motionProps above).
          const RowContainer: ElementType = reduceMotion
            ? canRemove
              ? Pressable
              : View
            : canRemove
              ? AnimatedPressable
              : Animated.View;
          const pressProps = canRemove
            ? {
                onLongPress: () => confirmDelete(item),
                delayLongPress: 350,
                accessibilityHint: 'Long press to remove this item',
                style: ({ pressed }: { pressed: boolean }) => [styles.itemRow, pressed && styles.itemRowPressed],
              }
            : { style: styles.itemRow };
          return (
            <RowContainer key={item.id} {...pressProps} {...motionProps}>
              <View style={styles.itemBody}>
                {editingId === item.id ? (
                  <View style={styles.editRow}>
                    <TextInput
                      style={[styles.input, styles.editInput]}
                      value={editText}
                      onChangeText={setEditText}
                      maxLength={200}
                      autoFocus
                      returnKeyType="done"
                      onSubmitEditing={() => saveEdit(item)}
                      onBlur={() => saveEdit(item)}
                      accessibilityLabel="Item name"
                    />
                    <AppPressable
                      // Press-in lands before the input's blur, which would otherwise save the rename.
                      onPressIn={() => {
                        cancelEditRef.current = true;
                      }}
                      onPress={() => setEditingId(null)}
                      style={styles.iconButton}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={`Cancel renaming ${item.label}`}
                    >
                      <Ionicons name="close" size={t.iconSize.action} color={t.colors.text.secondary} />
                    </AppPressable>
                  </View>
                ) : readOnly ? (
                  <Text style={styles.itemLabel}>
                    {item.label}
                    {claim.state !== 'open' && claim.packed ? ' (packed)' : ''}
                  </Text>
                ) : (
                  <AppPressable
                    onPress={() => {
                      cancelEditRef.current = false;
                      setEditText(item.label);
                      setEditingId(item.id);
                    }}
                    disabled={pending}
                    style={styles.renameTarget}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`Rename ${item.label}${claim.state !== 'open' && claim.packed ? ' (packed)' : ''}`}
                  >
                    <View style={styles.renameRow}>
                      <Text style={styles.itemLabel} numberOfLines={2}>
                        {item.label}
                      </Text>
                      <Ionicons name="pencil-outline" size={t.iconSize.xs} color={t.colors.text.muted} />
                    </View>
                  </AppPressable>
                )}
                {claim.state !== 'open' ? (
                  <View style={styles.claimRow}>
                    <Avatar
                      size="xs"
                      name={memberDisplayName(members, claim.state === 'mine' ? currentUserId : claim.userId)}
                    />
                    <Text style={styles.itemMeta} numberOfLines={1}>
                      {packingClaimLine(item, members, currentUserId)}
                    </Text>
                  </View>
                ) : null}
                <View style={styles.actionRow}>
                  {readOnly ? null : claim.state === 'open' ? (
                    <AppPressable
                      onPress={() => handleUpdate(item, { claimed: true, broughtBy: currentUserId })}
                      disabled={pending || busyId === item.id}
                      style={styles.actionButton}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={`I'll bring it: ${item.label}`}
                    >
                      <Text style={styles.actionText}>I'll bring it</Text>
                    </AppPressable>
                  ) : null}
                  {!readOnly && claim.state === 'mine' ? (
                    <>
                      <AppPressable
                        onPress={() => handleUpdate(item, { packed: !claim.packed })}
                        disabled={pending || busyId === item.id}
                        style={styles.actionButton}
                        activeOpacity={0.8}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: claim.packed }}
                        accessibilityLabel={`Packed: ${item.label}`}
                      >
                        <View style={[styles.checkbox, claim.packed && styles.checkboxOn]}>
                          {claim.packed ? <Ionicons name="checkmark" size={t.iconSize.sm} color={t.colors.accent.aqua} /> : null}
                        </View>
                        <Text style={styles.actionText}>Packed</Text>
                      </AppPressable>
                      <AppPressable
                        onPress={() => handleUpdate(item, { claimed: false, broughtBy: null })}
                        disabled={pending || busyId === item.id}
                        style={styles.actionButton}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel={`Not bringing it: ${item.label}`}
                      >
                        <Text style={styles.actionTextMuted}>Not bringing it</Text>
                      </AppPressable>
                    </>
                  ) : null}
                  {!readOnly && claim.state === 'theirs' && claim.canRelease ? (
                    <AppPressable
                      onPress={() => handleUpdate(item, { claimed: false, broughtBy: null })}
                      disabled={pending || busyId === item.id}
                      style={styles.actionButton}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove claim: ${item.label}`}
                    >
                      <Text style={styles.actionTextMuted}>Remove claim</Text>
                    </AppPressable>
                  ) : null}
                </View>
                <CrewSyncMarker item={item} />
              </View>
              {canRemove ? (
                <AppPressable
                  onPress={() => handleDelete(item)}
                  disabled={busyId === item.id}
                  style={styles.iconButton}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${item.label}`}
                >
                  <Ionicons name="trash-outline" size={t.iconSize.sm} color={t.colors.text.danger} />
                </AppPressable>
              ) : null}
            </RowContainer>
          );
        })
      )}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  container: {
    gap: t.spacing[3],
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  toggleText: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flex: 1,
  },
  formBox: {
    gap: t.spacing[2],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  formHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  formTitle: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flex: 1,
  },
  input: {
    backgroundColor: t.colors.bg.input,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    borderRadius: t.radii.default,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  inputFocused: {
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.ring.aqua,
  },
  fieldLabel: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  editRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
  },
  iconButton: {
    padding: t.spacing[1],
    // WCAG 2.5.5 / Apple HIG >=44pt touch target for these small (16-18px)
    // icon-only controls — padding alone can't reach it.
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.light,
    backgroundColor: t.colors.bg.secondary,
  },
  // R20 long-press affordance: a coral-tinted dim surfaces the destructive
  // intent while the row is held (no transform/spring — reduce-motion-safe).
  itemRowPressed: {
    backgroundColor: t.colors.ring.coral,
    borderColor: t.colors.accent.coral,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: t.radii.sm,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.input,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: {
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.ring.aqua,
  },
  itemBody: {
    flex: 1,
    minWidth: 0,
  },
  renameTarget: {
    // A one-line label is ~22pt tall; reach the 44pt touch target.
    minHeight: 44,
    justifyContent: 'center',
  },
  renameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
  },
  itemLabel: {
    flexShrink: 1,
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  itemMeta: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
    flexShrink: 1,
  },
  editInput: {
    paddingVertical: t.spacing[2],
  },
  claimRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    marginTop: t.spacing[1],
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[4],
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    minHeight: 44,
    justifyContent: 'center',
  },
  actionText: {
    ...typeStyle('label'),
    color: t.colors.accent.aqua,
  },
  actionTextMuted: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  templateHint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  templateRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  templateButton: {
    minHeight: 44,
    paddingHorizontal: t.spacing[4],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
    alignItems: 'center',
    justifyContent: 'center',
  },
  templateButtonText: {
    ...typeStyle('label'),
    color: t.colors.accent.aqua,
  },
}));
