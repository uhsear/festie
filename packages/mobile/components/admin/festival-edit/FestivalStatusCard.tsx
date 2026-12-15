import { View, Text } from 'react-native';
import AppPressable from '../../AppPressable';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTokens } from '../../../hooks/useTokens';
import { type ChecklistItem } from '@festie/shared/utils';
import { MANAGE_EDIT_COPY } from '@festie/shared/constants/manageEditCopy';
import type { Dispatch, SetStateAction } from 'react';
import { useStyles } from './styles';

const CHECK_PREFIX = { done: 'Done', todo: 'To do', warn: 'Warning' } as const;

const TOOLS = [
  { label: 'Import lineup', pathname: '/admin/lineup-import', withId: true },
  { label: 'Preview', pathname: '/admin/festival-preview', withId: true },
  { label: 'Festival artists', pathname: '/admin/festival-links', withId: true },
  { label: 'All artists', pathname: '/admin/artists', withId: false },
] as const;

/** Organizer mode: the status text of organizerFestivalStatus replaces the admin chip, and Submit for review replaces Publish. */
interface OrganizerStatusProps {
  view: { state: 'draft' | 'review' | 'changes' | 'live'; chip: string; text: string };
  isOwner: boolean;
  submitsForReview: boolean;
  busy: boolean;
  onWithdraw: () => void;
}

interface FestivalStatusCardProps {
  canPublish: boolean;
  checklist: ChecklistItem[];
  editingId: string | null;
  goToMapEditor: (stageId?: string) => void;
  publishHint: string | null;
  organizer?: OrganizerStatusProps;
  setConfirmPublish: Dispatch<SetStateAction<boolean>>;
  status: { state: "draft" | "published"; chip: "Draft" | "Published"; edited: string; };
}

export default function FestivalStatusCard({
  canPublish,
  checklist,
  editingId,
  goToMapEditor,
  publishHint,
  organizer,
  setConfirmPublish,
  status,
}: FestivalStatusCardProps) {
  const styles = useStyles();
  const t = useTokens();
  const router = useRouter();
  const isDraft = organizer ? organizer.view.state !== 'live' : status.state === 'draft';
  const inReview = organizer?.view.state === 'review';
  const publishLabel = !organizer?.submitsForReview
    ? 'Publish festival'
    : organizer.view.state === 'changes'
      ? MANAGE_EDIT_COPY.submitAgain
      : MANAGE_EDIT_COPY.submit;
  return (
    <View style={styles.card}>
      <View style={styles.statusRow}>
        <View style={[styles.chip, isDraft ? styles.chipDraft : styles.chipLive]}>
          <Text style={[styles.chipText, isDraft ? styles.chipTextDraft : styles.chipTextLive]}>
            {organizer ? organizer.view.chip : status.chip}
          </Text>
        </View>
        {status.edited ? <Text style={styles.statusEdited}>{status.edited}</Text> : null}
      </View>
      {organizer ? <Text style={styles.emptyHint}>{organizer.view.text}</Text> : null}
      {inReview ? <Text style={styles.emptyHint}>{MANAGE_EDIT_COPY.reviewWait}</Text> : null}
      {inReview && organizer?.isOwner ? (
        <AppPressable
          onPress={organizer.onWithdraw}
          disabled={organizer.busy}
          style={styles.locationBtn}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={MANAGE_EDIT_COPY.withdraw}
        >
          <Text style={styles.locationBtnText}>{MANAGE_EDIT_COPY.withdraw}</Text>
        </AppPressable>
      ) : null}
      {isDraft ? (
        <>
          {organizer ? null : <Text style={styles.emptyHint}>This festival is a draft. Only admins can see it.</Text>}
          <View>
            <Text style={styles.checklistTitle} accessibilityRole="header">
              {organizer ? MANAGE_EDIT_COPY.checklistTitle : 'Before you publish'}
            </Text>
            <Text style={styles.emptyHint}>Based on the last save.</Text>
          </View>
          {checklist.map((item) => (
            <View key={item.key} style={styles.checkRow}>
              <Ionicons
                name={item.status === 'done' ? 'checkmark-circle' : item.status === 'todo' ? 'close-circle' : 'warning'}
                size={t.iconSize.md}
                color={
                  item.status === 'done'
                    ? t.colors.accent.aqua
                    : item.status === 'todo'
                      ? t.colors.accent.coral
                      : t.colors.accent.amber
                }
              />
              <Text style={styles.checkText} accessibilityLabel={`${CHECK_PREFIX[item.status]}: ${item.label}`}>
                {item.label}
              </Text>
              {!organizer && item.key === 'sets' && item.status !== 'done' ? (
                <AppPressable
                  onPress={() => router.push({ pathname: '/admin/lineup-import', params: { id: editingId } })}
                  style={styles.locationBtn}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Import lineup"
                >
                  <Text style={styles.locationBtnText}>Import lineup</Text>
                </AppPressable>
              ) : null}
              {!organizer && item.key === 'pins' && item.status === 'warn' ? (
                <AppPressable
                  onPress={() => goToMapEditor()}
                  style={styles.locationBtn}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Edit map"
                >
                  <Text style={styles.locationBtnText}>Edit map</Text>
                </AppPressable>
              ) : null}
            </View>
          ))}
          {!organizer || organizer.isOwner ? (
            <AppPressable
              onPress={() => setConfirmPublish(true)}
              style={[styles.actionBtn, styles.saveBtn, !canPublish && styles.btnDisabled]}
              activeOpacity={0.7}
              disabled={!canPublish}
              accessibilityRole="button"
              accessibilityLabel={publishLabel}
              accessibilityState={{ disabled: !canPublish }}
            >
              <Text style={styles.saveBtnText} maxFontSizeMultiplier={1.4}>
                {publishLabel}
              </Text>
            </AppPressable>
          ) : null}
          {publishHint ? <Text style={styles.emptyHint}>{publishHint}</Text> : null}
        </>
      ) : null}
      {/* Always available, draft or published: the checklist's Import lineup button disappears once sets are done. */}
      {editingId && !organizer ? (
        <View style={{ gap: t.spacing[2] }}>
          <Text style={styles.checklistTitle} accessibilityRole="header">
            Tools
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[2] }}>
            {TOOLS.map((tool) => (
              <AppPressable
                key={tool.label}
                onPress={() => router.push({ pathname: tool.pathname, params: tool.withId ? { id: editingId } : {} })}
                style={styles.locationBtn}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={tool.label}
              >
                <Text style={styles.locationBtnText}>{tool.label}</Text>
              </AppPressable>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}
