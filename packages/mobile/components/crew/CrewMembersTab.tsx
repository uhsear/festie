import {
  View,
  Text,
  TextInput,
  FlatList,
  ActivityIndicator,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCrewDaysIndex, useFestivalEnded } from '@festie/shared/hooks';
import { useFestivalStore, useModerationStore } from '@festie/shared/stores';
import { COPY, DEFAULT_CREW_MAX_MEMBERS, MODERATION_COPY } from '@festie/shared/constants';
import {
  formatInviteExpiry,
  crewCopy,
  memberAvatarUrl,
  FESTIE_ORIGIN,
  memberIsOwner,
  crewMemberHandle,
  crewMemberLabel,
  memberCountLabel,
  memberDayChips,
} from '@festie/shared/utils';
import type { Crew, CrewMember, Festival, User } from '@festie/shared/types';
import { useTokens, useLargeText, MAX_FONT_SCALE } from '../../hooks/useTokens';
import Button from '../Button';
import AppPressable from '../AppPressable';
import FestieIcon from '../FestieIcon';
import TextField from '../TextField';
import Avatar from '../Avatar';
import EmptyState from '../EmptyState';
import SectionLabel from '../SectionLabel';
import CrewMyDays from '../CrewMyDays';
import CrewLockRow from '../CrewLockRow';
import MemberDayChips from '../MemberDayChips';
import { useRef, useState, type Dispatch, type ReactElement, type ReactNode, type RefObject, type SetStateAction } from 'react';
import { chunkCells } from '../../lib/columns';
import CrewColumns from './CrewColumns';
import CrewSection from './CrewSection';
import MemberSafetySheet from './MemberSafetySheet';
import { useKeptScroll, type SectionPlaces } from '../../hooks/useKeptScroll';
import { useKeyboardInset } from '../../hooks/useKeyboardInset';
import { useStyles } from './styles';

type MemberRow = CrewMember & { key: string };

interface CrewMembersTabProps {
  crew: Crew;
  crewFestival: Festival | null | undefined;
  crewRefreshControl: ReactElement;
  staleNote?: ReactNode;
  editTotemEmoji: string;
  editTotemName: string;
  festivalDays: ReturnType<typeof useFestivalStore.getState>['days'];
  forceAddBusy: boolean;
  forceAddName: string;
  forceAddOpen: boolean;
  handleDelete: (crewId: string, crewName: string, memberCount: number) => void;
  handleForceAdd: (crewId: string) => Promise<void>;
  handleKick: (crewId: string, member: CrewMember, onDone?: () => void) => void;
  handleLeave: (crewId: string) => void;
  handleOwnerLeave: (crewId: string, crewName: string, members: CrewMember[], selfId: string) => void;
  handleReform: (sourceCrewId: string, sourceFestivalId: string | undefined) => void;
  handleRegenerate: (crewId: string) => void;
  handleSaveRename: (crewId: string) => Promise<void>;
  handleSaveTotem: (crewId: string) => Promise<void>;
  handleShareInvite: (code: string, crewName: string) => void;
  handleTransfer: (crewId: string, member: CrewMember, onDone?: () => void) => void;
  inviteExpiry: ReturnType<typeof formatInviteExpiry>;
  inviteExpired: boolean;
  isOwner: boolean;
  /** The festival on screen is archived; it need not be the crew's. */
  readOnly: boolean;
  /** Width of one member column, or null while the tab is one column. */
  paneWidth: number | null;
  memberListStyle: StyleProp<ViewStyle>;
  members: CrewMember[];
  openTotemEditor: (c: Crew) => void;
  reformBusy: boolean;
  regenBusy: boolean;
  renameBusy: boolean;
  renameOpen: boolean;
  renameText: string;
  sectionPlaces: RefObject<SectionPlaces>;
  setEditTotemEmoji: Dispatch<SetStateAction<string>>;
  setEditTotemName: Dispatch<SetStateAction<string>>;
  setForceAddName: Dispatch<SetStateAction<string>>;
  setForceAddOpen: Dispatch<SetStateAction<boolean>>;
  setInviteQrOpen: Dispatch<SetStateAction<boolean>>;
  setRenameOpen: Dispatch<SetStateAction<boolean>>;
  setRenameText: Dispatch<SetStateAction<string>>;
  setTotemEditOpen: Dispatch<SetStateAction<boolean>>;
  tabBodyStyle: StyleProp<ViewStyle>;
  totemBusy: boolean;
  totemEditOpen: boolean;
  user: User;
}

export default function CrewMembersTab({
  crew,
  crewFestival,
  crewRefreshControl,
  staleNote,
  editTotemEmoji,
  editTotemName,
  festivalDays,
  forceAddBusy,
  forceAddName,
  forceAddOpen,
  handleDelete,
  handleForceAdd,
  handleKick,
  handleLeave,
  handleOwnerLeave,
  handleReform,
  handleRegenerate,
  handleSaveRename,
  handleSaveTotem,
  handleShareInvite,
  handleTransfer,
  inviteExpiry,
  inviteExpired,
  isOwner,
  readOnly: festivalReadOnly,
  memberListStyle,
  members,
  openTotemEditor,
  paneWidth,
  reformBusy,
  regenBusy,
  renameBusy,
  renameOpen,
  renameText,
  sectionPlaces,
  setEditTotemEmoji,
  setEditTotemName,
  setForceAddName,
  setForceAddOpen,
  setInviteQrOpen,
  setRenameOpen,
  setRenameText,
  setTotemEditOpen,
  tabBodyStyle,
  totemBusy,
  totemEditOpen,
  user,
}: CrewMembersTabProps) {
  // A crew of another festival stays editable: 'Take this crew to another festival' opens one while the old festival is still selected.
  const readOnly = festivalReadOnly && !!crewFestival;
  const ended = useFestivalEnded(crew);
  const styles = useStyles();
  const t = useTokens();
  const largeText = useLargeText();
  const blockedUserIds = useModerationStore((s) => s.blockedUserIds);
  const daysIndex = useCrewDaysIndex();
  const rows = chunkCells(
    members.map((m): MemberRow => ({ ...m, key: m.userId })),
    paneWidth ? 2 : 1,
    (row): row is MemberRow => true,
  );
  const listRef = useRef<FlatList<(typeof rows)[number]>>(null);
  const keyboardInset = useKeyboardInset(() => {
    if (TextInput.State.currentlyFocusedInput()) listRef.current?.scrollToEnd();
  });
  const keptScroll = useKeptScroll(sectionPlaces, 'members', (offset) => listRef.current?.scrollToOffset({ offset, animated: false }));
  const [safetyMember, setSafetyMember] = useState<CrewMember | null>(null);
  // The sheet slides out with the last member still in it, and its key gives each open an empty report.
  const [lastSafety, setLastSafety] = useState<{ member: CrewMember | null; opens: number }>({ member: null, opens: 0 });
  const sheetMember = safetyMember ?? lastSafety.member;
  const openSafety = (member: CrewMember) => {
    setSafetyMember(member);
    setLastSafety(({ opens }) => ({ member, opens: opens + 1 }));
  };
  const closeSafety = () => setSafetyMember(null);
  // Owners may hand over to or remove another member; both hit admin-gated shared store actions.
  const canManageMember = (member: CrewMember) => {
    const rowIsOwner = memberIsOwner(member, crew.owner);
    const isSelf = member.userId === user.id;
    return isOwner && !readOnly && !rowIsOwner && !isSelf;
  };
  const hasTotem = !!(crew.totem_emoji || crew.totem_name);
  const newCodeProps = {
    testID: 'crew-action-regenerate-invite',
    onPress: () => handleRegenerate(crew.id),
    accessibilityHint: 'The old code stops working.',
  };
  // Cancels the current code, so it looks quieter than Share. With an expired code it is the invite card's only button.
  const newCodeButton = !isOwner ? null : inviteExpired ? (
    <AppPressable
      {...newCodeProps}
      disabled={regenBusy}
      style={styles.inviteActionButton}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel="Get a new code"
    >
      {regenBusy ? (
        <ActivityIndicator size="small" color={t.colors.accent.aqua} />
      ) : (
        <Ionicons name="refresh" size={t.iconSize.sm} color={t.colors.accent.aqua} />
      )}
      <Text style={styles.inviteActionLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>Get a new code</Text>
    </AppPressable>
  ) : (
    <Button
      {...newCodeProps}
      variant="ghost"
      size="sm"
      label="Replace invite code"
      loading={regenBusy}
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      style={styles.flexButton}
    />
  );
  const newCrewLabel = reformBusy ? COPY.crewReform.busy : COPY.crewReform.action;
  const newCrewProps = {
    testID: 'crew-action-reform',
    onPress: () => handleReform(crew.id, crew.festivalId),
    accessibilityHint: 'Starts a new crew for another festival',
  };
  // A filled button first on an ended festival, where it is the one next step; a row under Manage otherwise.
  const newCrewRow = readOnly ? (
    <Button {...newCrewProps} icon="arrow-redo-outline" label={newCrewLabel} loading={reformBusy} maxFontSizeMultiplier={MAX_FONT_SCALE} />
  ) : (
    <AppPressable
      {...newCrewProps}
      style={styles.overlapToggle}
      disabled={reformBusy}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={newCrewLabel}
    >
      <Ionicons name="arrow-redo-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
      <Text style={styles.overlapToggleText}>{newCrewLabel}</Text>
      {reformBusy ? (
        <ActivityIndicator size="small" color={t.colors.accent.aqua} />
      ) : (
        <Ionicons name="chevron-forward" size={t.iconSize.sm} color={t.colors.accent.aqua} />
      )}
    </AppPressable>
  );
  const renderMember = (item: CrewMember) => {
    const role = memberIsOwner(item, crew.owner) ? 'Owner' : undefined;
    const displayName = crewMemberLabel(item);
    const handle = crewMemberHandle(item);
    const isSelf = item.userId === user.id;
    const blockedBadge = blockedUserIds.includes(item.userId) ? MODERATION_COPY.blockedBadge : null;
    const menuLabel = canManageMember(item) ? MODERATION_COPY.memberOptionsLabel : MODERATION_COPY.menuLabel;
    const memberDays = crewFestival ? festivalDays : [];
    const rowLabel = [
      isSelf ? `${displayName} (you)` : displayName,
      handle,
      role,
      blockedBadge,
      memberDayChips(daysIndex, item.userId, memberDays, ended).a11y,
    ].filter(Boolean).join(', ');
    return (
      <View key={item.userId} style={[styles.memberRow, largeText && styles.memberRowWrap, paneWidth ? { width: paneWidth } : null]}>
        <Avatar name={displayName} image={memberAvatarUrl(item, FESTIE_ORIGIN)} size="md" decorative />
        {/* One stop for a screen reader. The menu button stays outside it, because iOS hides what is inside. */}
        <View style={styles.memberInfo} accessible accessibilityLabel={rowLabel}>
          {/* "(you)" stays outside the name, so a cut-off name never hides it. */}
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.spacing[1] }}>
            <Text style={[styles.memberName, { flexShrink: 1 }]} numberOfLines={2}>
              {displayName}
            </Text>
            {isSelf ? <Text style={styles.memberName}>(you)</Text> : null}
          </View>
          {handle ? <Text style={styles.memberRole} numberOfLines={1}>{handle}</Text> : null}
          {blockedBadge ? <Text style={styles.memberRole}>{blockedBadge}</Text> : null}
          <MemberDayChips userId={item.userId} role={role} days={memberDays} />
        </View>
        {!isSelf ? (
          <AppPressable
            testID={`crew-member-safety-${item.userId}`}
            onPress={() => openSafety(item)}
            style={styles.manageButton}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`${menuLabel} ${displayName}`}
          >
            <Ionicons name="ellipsis-horizontal" size={t.iconSize.sm} color={t.colors.text.secondary} />
          </AppPressable>
        ) : null}
      </View>
    );
  };
  return (
    <CrewSection>
    <FlatList
      ref={listRef}
      {...keptScroll.handlers}
      // A full crew at once, so the list is at its real height, with no blank rows, when the kept place returns.
      initialNumToRender={DEFAULT_CREW_MAX_MEMBERS}
      style={tabBodyStyle}
      data={rows}
      keyExtractor={(row) => row.key}
      contentContainerStyle={memberListStyle}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
      refreshControl={crewRefreshControl}
      renderItem={({ item }) =>
        'items' in item ? <View style={styles.columnsRow}>{item.items.map(renderMember)}</View> : renderMember(item)
      }
      ListHeaderComponent={
        <View style={styles.membersHeader}>
          {staleNote}
          {readOnly ? newCrewRow : null}
          <Text style={styles.memberCount} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {memberCountLabel(members.length, crew.maxMembers)}
          </Text>
        </View>
      }
      ListEmptyComponent={
        <EmptyState
          icon="person-outline"
          title="No members yet"
          message={readOnly ? undefined : 'Share your invite code to bring friends in.'}
          action={
            !readOnly && crew.inviteCode && !inviteExpired
              ? { label: 'Share invite', onPress: () => handleShareInvite(crew.inviteCode!, crew.name) }
              : undefined
          }
        />
      }
      ListFooterComponent={
        <>{readOnly ? null : (
        <View style={styles.tabFooter}>
          <CrewColumns
            left={crewFestival || crew.inviteCode ? (
              <>
                {!readOnly && crewFestival ? (
                  <CrewMyDays crewId={crew.id} myUserId={user.id} days={festivalDays} columnWidth={paneWidth} />
                ) : null}

                {!readOnly && crew.inviteCode ? (
                  <>
                    <SectionLabel>Invite and setup</SectionLabel>
                    <View style={styles.inviteBar}>
                      <Ionicons name="key-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden />
                      <Text style={styles.inviteLabel} maxFontSizeMultiplier={MAX_FONT_SCALE} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>Invite code</Text>
                      <Text style={styles.inviteCode} testID="crew-invite-code" maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityLabel={`Invite code ${crew.inviteCode}`}>
                        {crew.inviteCode}
                      </Text>
                      {inviteExpiry ? (
                        <Text style={styles.inviteExpiry} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                          {inviteExpired && !isOwner
                            ? 'Expired. Ask the crew owner for a new link.'
                            : inviteExpiry}
                        </Text>
                      ) : null}
                      {inviteExpired ? null : (
                        <View style={[styles.inviteActions, largeText && styles.inviteActionsWrap]}>
                          <AppPressable
                            testID="crew-action-share-invite"
                            onPress={() => handleShareInvite(crew.inviteCode!, crew.name)}
                            style={[styles.inviteActionButton, !largeText && styles.inviteActionEqual]}
                            activeOpacity={0.7}
                            accessibilityRole="button"
                            accessibilityLabel="Share invite link"
                          >
                            <Ionicons name="share-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
                            <Text style={styles.inviteActionLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>Share</Text>
                          </AppPressable>
                          <AppPressable
                            testID="crew-action-show-invite-qr"
                            onPress={() => setInviteQrOpen(true)}
                            style={[styles.inviteActionButton, !largeText && styles.inviteActionEqual]}
                            activeOpacity={0.7}
                            accessibilityRole="button"
                            accessibilityLabel="Show QR code"
                          >
                            <Ionicons name="qr-code-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
                            <Text style={styles.inviteActionLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>QR code</Text>
                          </AppPressable>
                        </View>
                      )}
                      {newCodeButton ? <View style={styles.inviteActions}>{newCodeButton}</View> : null}
                      {crew.maxMembers && members.length >= crew.maxMembers ? (
                        <Text style={styles.inviteExpiry} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                          {crewCopy.inviteCrewFull(isOwner)}
                        </Text>
                      ) : null}
                      {!isOwner && crew.inviteLocked ? (
                        <View style={styles.lockedLine} accessible accessibilityRole="text" accessibilityLabel={COPY.crewLock.lockedLine}>
                          <Ionicons name="lock-closed-outline" size={t.iconSize.sm} color={t.colors.text.secondary} />
                          <Text style={styles.inviteExpiry} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                            {COPY.crewLock.lockedLine}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </>
                ) : null}
              </>
            ) : null}
            right={
              <>
                <SectionLabel>Manage</SectionLabel>

                {newCrewRow}
                {isOwner && !readOnly && crew.inviteCode ? <CrewLockRow crewId={crew.id} /> : null}

                {/* Owner-only crew totem editor (rally marker: emoji + name). */}
                {isOwner ? (
                  totemEditOpen ? (
                    <View style={styles.forceAddBox}>
                      <Text style={styles.formLabel}>Crew totem</Text>
                      <View style={styles.totemFieldRow}>
                        <TextField
                          style={[styles.input, styles.totemEmojiInput]}
                          placeholder="Emoji"
                          value={editTotemEmoji}
                          onChangeText={setEditTotemEmoji}
                          maxLength={16}
                          autoCorrect={false}
                          accessibilityLabel="Crew totem emoji"
                        />
                        <TextField
                          style={[styles.input, styles.totemNameInput]}
                          placeholder="Totem name"
                          value={editTotemName}
                          onChangeText={setEditTotemName}
                          maxLength={40}
                          returnKeyType="done"
                          onSubmitEditing={() => handleSaveTotem(crew.id)}
                          accessibilityLabel="Crew totem name"
                        />
                      </View>
                      <View style={styles.forceAddRow}>
                        <Button
                          variant="secondary"
                          label="Cancel"
                          onPress={() => setTotemEditOpen(false)}
                          accessibilityHint="Closes the totem editor"
                          style={styles.flexButton}
                        />
                        <Button
                          label={totemBusy ? 'Saving…' : 'Save totem'}
                          onPress={() => handleSaveTotem(crew.id)}
                          disabled={totemBusy}
                          style={styles.flexButton}
                        />
                      </View>
                    </View>
                  ) : (
                    <AppPressable
                      testID="crew-action-edit-totem"
                      style={styles.overlapToggle}
                      onPress={() => openTotemEditor(crew)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={hasTotem ? 'Edit crew totem' : crewCopy.addTotem}
                      accessibilityHint={hasTotem ? undefined : crewCopy.totemExplainer}
                    >
                      <FestieIcon name="crew" size={t.iconSize.sm} color={t.colors.accent.aqua} />
                      <View style={styles.overlapToggleLabelStack}>
                        <Text style={styles.overlapToggleText}>{hasTotem ? 'Edit crew totem' : crewCopy.addTotem}</Text>
                        {hasTotem ? null : <Text style={styles.overlapToggleHint}>{crewCopy.totemExplainer}</Text>}
                      </View>
                      <Ionicons name="chevron-forward" size={t.iconSize.sm} color={t.colors.accent.aqua} />
                    </AppPressable>
                  )
                ) : null}

                {/* Rename (owner). */}
                {isOwner ? (
                  renameOpen ? (
                    <View style={styles.forceAddBox}>
                      <Text style={styles.formLabel}>Crew name</Text>
                      <TextField
                        style={styles.input}
                        value={renameText}
                        onChangeText={setRenameText}
                        maxLength={60}
                        returnKeyType="done"
                        onSubmitEditing={() => handleSaveRename(crew.id)}
                        accessibilityLabel="Crew name"
                      />
                      <View style={styles.forceAddRow}>
                        <Button
                          variant="secondary"
                          label="Cancel"
                          onPress={() => setRenameOpen(false)}
                          accessibilityHint="Closes the rename form"
                          style={styles.flexButton}
                        />
                        <Button
                          label={renameBusy ? 'Saving…' : 'Save'}
                          onPress={() => handleSaveRename(crew.id)}
                          disabled={renameBusy || !renameText.trim() || renameText.trim() === crew.name}
                          style={styles.flexButton}
                        />
                      </View>
                    </View>
                  ) : (
                    <AppPressable
                      testID="crew-action-rename"
                      style={styles.overlapToggle}
                      onPress={() => {
                        setRenameText(crew.name);
                        setRenameOpen(true);
                      }}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel="Rename crew"
                    >
                      <Ionicons name="pencil-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
                      <Text style={styles.overlapToggleText}>Rename crew</Text>
                      <Ionicons name="chevron-forward" size={t.iconSize.sm} color={t.colors.accent.aqua} />
                    </AppPressable>
                  )
                ) : null}

                {/* Force-add by username (admin-gated server-side). Shown to admins only. */}
                {user.isAdmin ? (
                  forceAddOpen ? (
                    <View style={styles.forceAddBox}>
                      <Text style={styles.formLabel}>Username</Text>
                      <Text style={styles.formHint}>Admin only.</Text>
                      <TextField
                        style={styles.input}
                        placeholder="username"
                        value={forceAddName}
                        onChangeText={setForceAddName}
                        autoCapitalize="none"
                        autoCorrect={false}
                        returnKeyType="done"
                        onSubmitEditing={() => handleForceAdd(crew.id)}
                        accessibilityLabel="Username to add"
                      />
                      <View style={styles.forceAddRow}>
                        <Button
                          variant="secondary"
                          label="Cancel"
                          onPress={() => {
                            setForceAddOpen(false);
                            setForceAddName('');
                          }}
                          accessibilityHint="Closes the add member form"
                          style={styles.flexButton}
                        />
                        <Button
                          label={forceAddBusy ? 'Adding…' : 'Add'}
                          onPress={() => handleForceAdd(crew.id)}
                          disabled={forceAddBusy || !forceAddName.trim()}
                          style={styles.flexButton}
                        />
                      </View>
                    </View>
                  ) : (
                    <AppPressable
                      testID="crew-action-force-add"
                      style={styles.overlapToggle}
                      onPress={() => setForceAddOpen(true)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel="Add member by username"
                      accessibilityHint="Admin only"
                    >
                      <Ionicons name="person-add-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
                      <Text style={styles.overlapToggleText}>Add member by username</Text>
                    </AppPressable>
                  )
                ) : null}

                <View style={styles.footerActions}>
                  <AppPressable
                    testID="crew-action-leave"
                    style={styles.dangerButton}
                    onPress={() =>
                      isOwner ? handleOwnerLeave(crew.id, crew.name, members, user.id) : handleLeave(crew.id)
                    }
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="Leave crew"
                  >
                    <Ionicons name="exit-outline" size={t.iconSize.sm} color={t.colors.text.danger} />
                    <Text style={styles.dangerButtonText}>Leave crew</Text>
                  </AppPressable>
                </View>
                {isOwner ? (
                  <View style={styles.footerActions}>
                    <AppPressable
                      testID="crew-action-delete"
                      style={styles.dangerButton}
                      onPress={() => handleDelete(crew.id, crew.name, members.length)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel="Delete crew"
                    >
                      <Ionicons name="trash-outline" size={t.iconSize.sm} color={t.colors.text.danger} />
                      <Text style={styles.dangerButtonText}>Delete crew</Text>
                    </AppPressable>
                  </View>
                ) : null}
              </>
            }
          />
          {keyboardInset > 0 ? <View style={{ height: keyboardInset }} /> : null}
        </View>
        )}</>
      }
    />
    {sheetMember ? (
      <MemberSafetySheet
        key={lastSafety.opens}
        visible={safetyMember !== null}
        crewId={crew.id}
        member={{ userId: sheetMember.userId, name: crewMemberLabel(sheetMember) }}
        onClose={closeSafety}
        // The confirm dialog opens over the sheet; the sheet closes only once the action succeeds.
        onMakeOwner={canManageMember(sheetMember) ? () => handleTransfer(crew.id, sheetMember, closeSafety) : undefined}
        onRemove={canManageMember(sheetMember) ? () => handleKick(crew.id, sheetMember, closeSafety) : undefined}
      />
    ) : null}
    </CrewSection>
  );
}
