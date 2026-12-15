import { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, RefreshControl, type ScrollViewInstance } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  addOrganizationMember,
  fetchAdminFestivals,
  fetchOrganization,
  handBackFestival,
  mapErrorToUserMessage,
  organizerFestivalStatus,
  removeOrganizationMember,
  removePendingMember,
  setOrganizationStatus,
  setOrganizationVerified,
  transferFestival,
  updateManageOrganization,
  withReauth,
  type AdminFestivalSummary,
  type AdminOrganizationDetail,
  type OrgRole,
} from '@festie/shared/services';
import { useAuthStore } from '@festie/shared/stores';
import { orgStatusLabel, pluralize } from '@festie/shared/utils';
import AppPressable from '../../components/AppPressable';
import SectionLabel from '../../components/SectionLabel';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import Button from '../../components/Button';
import { ConfirmDialog, LabeledTextInput, useNoticeScroll, useReauthPrompt } from '../../components/admin';
import NoticeBanner from '../../components/admin/NoticeBanner';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';

/**
 * Admin — one organization. The native mirror of the web AdminOrganizationDetail
 * (packages/web/src/components/admin/AdminOrganizationDetail.tsx), limited to
 * status (Activate / Suspend), verification, rename, members by email and its
 * festivals (hand back, move one in).
 *
 *   GET    /admin/organizations/:id                        → detail (members, pending invites, festivals, usage)
 *   PUT    /manage/organizations/:id                       → { name } (rename)
 *   POST   /admin/organizations/:id/members                → { email, role } (reauth)
 *   POST   /admin/organizations/:id/festivals              → { festivalId } move a festival in (reauth)
 *   DELETE /admin/organizations/:id/festivals/:festivalId  → hand a festival back (reauth)
 *   PUT    /admin/organizations/:id/status                 → { status, reason? }
 *   PUT    /admin/organizations/:id/verified               → { verified }
 *   DELETE /admin/organizations/:id/members/:userId        → remove a member (reauth)
 *   DELETE /admin/organizations/:id/pending-members/:email → remove an invite (reauth)
 *
 * Suspend needs a reason (it stays in the audit log) and a confirm step. Hidden
 * when ORGANIZER_PLATFORM_ENABLED is off (user.organizerPlatform === false).
 *
 * Route: /admin/organization-detail?id=.
 */

const TITLE = 'Organization';
const REFRESH_FAILED = "Couldn't refresh the details. Pull down to refresh.";
const ROLES: readonly { value: OrgRole; label: string }[] = [
  { value: 'owner', label: 'Owner' },
  { value: 'editor', label: 'Editor' },
  { value: 'viewer', label: 'Viewer' },
];
type FestivalAction = { kind: 'handback' | 'move'; id: string; name: string };

const labelCase = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

export default function AdminOrganizationDetailScreen() {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const organizerPlatform = useAuthStore((s) => s.user?.organizerPlatform);
  const { id } = useLocalSearchParams<{ id?: string }>();

  const [org, setOrg] = useState<AdminOrganizationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ text: string; error: boolean } | null>(null);
  const [suspending, setSuspending] = useState(false);
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState<'activate' | 'suspend' | null>(null);
  const [confirmVerify, setConfirmVerify] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [newName, setNewName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<OrgRole>('owner');
  const [festivalAction, setFestivalAction] = useState<FestivalAction | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [allFestivals, setAllFestivals] = useState<AdminFestivalSummary[] | null>(null);
  const [festivalsFailed, setFestivalsFailed] = useState(false);
  const [removal, setRemoval] = useState<{ userId?: string; email?: string; label: string } | null>(null);
  const dismissBanner = useCallback(() => setBanner(null), []);
  const { ask, reauthDialog } = useReauthPrompt();
  // The password prompt is a second Modal, so the confirm dialogs stay hidden for the rest of that action.
  const [reauthed, setReauthed] = useState(false);
  const askReauth = useCallback(() => {
    setReauthed(true);
    return ask();
  }, [ask]);

  // Speaks each new banner on iOS too; the ref stays unattached because the banner is fixed above the scroll area.
  useNoticeScroll<ScrollViewInstance>(banner);

  const enabled = isAdmin && organizerPlatform !== false && !!id;

  // Returns false when the reload failed. The loaded organization stays; the screen shows the error only while org is null.
  const load = useCallback(async (): Promise<boolean> => {
    if (!id) return true;
    try {
      setOrg(await fetchOrganization(id));
      return true;
    } catch {
      return false;
    }
  }, [id]);

  // After a saved change: say it saved, and say so when the reload behind it failed, so the card is not mistaken for current.
  const settle = useCallback(
    async (text: string) => {
      const fresh = await load();
      setBanner(fresh ? { text, error: false } : { text: `${text} ${REFRESH_FAILED}`, error: true });
    },
    [load],
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void load()
      .then((fresh) => setBanner(fresh ? null : { text: REFRESH_FAILED, error: true }))
      .finally(() => setRefreshing(false));
  }, [load]);

  useEffect(() => {
    if (!enabled) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once guard: nothing to fetch, so clear the initial loading flag.
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    load().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, load]);

  const runStatus = useCallback(async () => {
    if (!id || !confirm) return;
    const status = confirm === 'suspend' ? 'suspended' : 'active';
    setBusy(true);
    try {
      await setOrganizationStatus(id, status, confirm === 'suspend' ? reason.trim() : undefined);
      setSuspending(false);
      setReason('');
      await settle(status === 'suspended' ? 'Organization is suspended.' : 'Organization is active.');
    } catch (err) {
      setBanner({ text: mapErrorToUserMessage(err, "Couldn't change the status. Try again."), error: true });
    } finally {
      setConfirm(null);
      setBusy(false);
    }
  }, [id, confirm, reason, settle]);

  const toggleVerified = useCallback(async () => {
    if (!id || !org) return;
    const next = !org.verifiedAt;
    setBusy(true);
    try {
      await setOrganizationVerified(id, next);
      await settle(next ? 'Organization is verified.' : 'Verification removed.');
    } catch (err) {
      setBanner({ text: mapErrorToUserMessage(err, "Couldn't change verification. Try again."), error: true });
    } finally {
      setConfirmVerify(false);
      setBusy(false);
    }
  }, [id, org, settle]);

  const runRemoval = useCallback(async () => {
    if (!id || !removal) return;
    const { userId, email, label } = removal;
    setBusy(true);
    try {
      // The server gates member changes behind a recent password check. null means the prompt was cancelled.
      const done = await withReauth(
        async () => {
          if (userId) await removeOrganizationMember(id, userId);
          else if (email) await removePendingMember(id, email);
          return true;
        },
        askReauth,
        { retryWrongPassword: true },
      );
      if (done) {
        await settle(`Removed ${label}.`);
      }
    } catch (err) {
      setBanner({ text: mapErrorToUserMessage(err, "Couldn't remove it. Try again."), error: true });
    } finally {
      setRemoval(null);
      setReauthed(false);
      setBusy(false);
    }
  }, [id, removal, askReauth, settle]);

  const rename = useCallback(async () => {
    if (!id) return;
    setBusy(true);
    try {
      // The organizer PUT lets an admin rename a verified organization, which an owner cannot do.
      await updateManageOrganization(id, { name: newName.trim() });
      setNewName('');
      await settle('Organization renamed.');
    } catch (err) {
      setBanner({ text: mapErrorToUserMessage(err, "Couldn't rename it. Try again."), error: true });
    } finally {
      setBusy(false);
    }
  }, [id, newName, settle]);

  const addMember = useCallback(async () => {
    if (!id) return;
    setBusy(true);
    try {
      const added = await withReauth(
        () => addOrganizationMember(id, { email: email.trim().toLowerCase(), role }),
        askReauth,
        { retryWrongPassword: true },
      );
      if (added) {
        setEmail('');
        await settle('Member added. A person without an account joins when they sign in with this email and confirm it.');
      }
    } catch (err) {
      setBanner({ text: mapErrorToUserMessage(err, "Couldn't add the member. Try again."), error: true });
    } finally {
      setReauthed(false);
      setBusy(false);
    }
  }, [id, email, role, askReauth, settle]);

  const loadFestivals = useCallback(() => {
    setFestivalsFailed(false);
    fetchAdminFestivals()
      .then((rows) => setAllFestivals(Array.isArray(rows) ? rows : []))
      .catch(() => setFestivalsFailed(true));
  }, []);

  const openMove = useCallback(() => {
    const next = !moveOpen;
    setMoveOpen(next);
    if (next && !allFestivals) loadFestivals();
  }, [moveOpen, allFestivals, loadFestivals]);

  const runFestivalAction = useCallback(async () => {
    if (!id || !festivalAction) return;
    const { kind, id: festivalId } = festivalAction;
    setBusy(true);
    try {
      const done = await withReauth(
        async () => {
          if (kind === 'handback') await handBackFestival(id, festivalId);
          else await transferFestival(id, festivalId);
          return true;
        },
        askReauth,
        { retryWrongPassword: true },
      );
      if (done) {
        setMoveOpen(false);
        await settle(kind === 'handback' ? 'Festival handed back to Festie.' : 'Festival moved.');
      }
    } catch (err) {
      setBanner({ text: mapErrorToUserMessage(err, "Couldn't finish that. Try again."), error: true });
    } finally {
      setFestivalAction(null);
      setReauthed(false);
      setBusy(false);
    }
  }, [id, festivalAction, askReauth, settle]);

  const header = <Stack.Screen options={{ headerShown: true, title: TITLE }} />;

  if (!enabled) {
    return (
      <View style={styles.screen}>
        <EmptyState
          icon="lock-closed-outline"
          title={isAdmin ? 'Organizations are off' : 'Admins only'}
          message={isAdmin ? 'The organizer platform is not turned on.' : 'This area is restricted to festival administrators.'}
        />
        {header}
      </View>
    );
  }

  if (loading) {
    return (
      <View style={styles.screen}>
        <LoadingState label="Loading organization" />
        {header}
      </View>
    );
  }

  if (!org) {
    return (
      <View style={styles.screen}>
        <LoadErrorState
          title="Couldn't load this organization"
          message="Something went wrong reaching the server."
          action={{ label: 'Try again', onPress: () => { setLoading(true); void load().finally(() => setLoading(false)); } }}
        />
        {header}
      </View>
    );
  }

  const verified = !!org.verifiedAt;
  const reasonMissing = reason.trim().length === 0;
  const ownFestivals = org.festivals.filter((f) => !f.deleted);
  const ownIds = new Set(org.festivals.map((f) => f.id));
  const movable = (allFestivals ?? []).filter((f) => !ownIds.has(f.id));
  const storedMb = Math.round((org.usage.uploadedBytes / (1024 * 1024)) * 10) / 10;

  return (
    <View style={styles.screen}>
      {banner ? <NoticeBanner notice={banner} onDismiss={dismissBanner} /> : null}
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(t.spacing[6], insets.bottom + t.spacing[2]) }]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={t.colors.accent.aqua}
            colors={[t.colors.accent.aqua]}
            progressBackgroundColor={t.colors.bg.secondary}
          />
        }
      >
        <View style={styles.card}>
          <Text style={styles.name}>{org.name}</Text>
          <Text style={styles.sub}>
            {labelCase(org.kind)}. Status: {orgStatusLabel(org.status)}.{' '}
            {verified ? 'Verified: it publishes without review.' : 'Not verified: every first publish needs review.'}
          </Text>
          {org.website ? <Text style={styles.hint}>{org.website}</Text> : null}
          <Text style={styles.hint}>
            {pluralize(org.usage.festivals, 'festival')} ({pluralize(org.usage.drafts, 'draft')}).{' '}
            {pluralize(org.usage.announcementsThisMonth, 'announcement')} this month. {storedMb} MB of site-plan images
            stored.
          </Text>

          {suspending ? (
            <View style={styles.suspendBlock}>
              <LabeledTextInput
                label="Why is it suspended?"
                value={reason}
                onChangeText={setReason}
                maxLength={500}
                multiline
                hint="Its members cannot save changes. The reason stays in the audit log."
              />
              <View style={styles.actions}>
                <Button
                  label="Cancel"
                  variant="secondary"
                  style={styles.flexBtn}
                  onPress={() => {
                    setSuspending(false);
                    setReason('');
                  }}
                />
                <Button
                  label="Suspend"
                  variant="danger"
                  style={styles.flexBtn}
                  disabled={reasonMissing || busy}
                  onPress={() => setConfirm('suspend')}
                  accessibilityLabel={`Suspend ${org.name}`}
                />
              </View>
            </View>
          ) : (
            <View style={styles.actions}>
              <Button
                label={verified ? 'Remove verification' : 'Verify'}
                variant="secondary"
                style={styles.flexBtn}
                disabled={busy}
                onPress={() => setConfirmVerify(true)}
                accessibilityLabel={`${verified ? 'Remove verification from' : 'Verify'} ${org.name}`}
              />
              {org.status !== 'active' ? (
                <Button
                  label={org.status === 'pending' ? 'Activate' : 'Activate again'}
                  style={styles.flexBtn}
                  disabled={busy}
                  onPress={() => setConfirm('activate')}
                  accessibilityLabel={`Activate ${org.name}`}
                />
              ) : null}
              {org.status !== 'suspended' ? (
                <Button
                  label="Suspend"
                  variant="danger"
                  style={styles.flexBtn}
                  disabled={busy}
                  onPress={() => setSuspending(true)}
                  accessibilityLabel={`Suspend ${org.name}`}
                />
              ) : null}
            </View>
          )}
        </View>

        <SectionLabel>Rename</SectionLabel>
        <View style={styles.card}>
          <LabeledTextInput
            label="New name"
            value={newName}
            onChangeText={setNewName}
            placeholder={org.name}
            maxLength={80}
            hint={verified ? 'Owners cannot rename a verified organization. Only you can.' : undefined}
          />
          <Button
            label="Rename"
            variant="secondary"
            disabled={busy || newName.trim().length < 2 || newName.trim() === org.name}
            onPress={() => void rename()}
            accessibilityLabel={`Rename ${org.name}`}
          />
        </View>

        <SectionLabel>Members ({org.members.length})</SectionLabel>
        <View style={styles.card}>
          {org.members.length === 0 ? <Text style={styles.hint}>No members yet.</Text> : null}
          {org.members.map((m) => (
            <View key={m.userId} style={styles.memberRow}>
              <View style={styles.festivalBody}>
                <Text style={styles.memberName}>@{m.username}</Text>
                {m.email ? <Text style={styles.hint}>{m.email}</Text> : null}
                <Text style={styles.hint}>
                  {labelCase(m.role)}
                  {m.active ? '' : ' · inactive'}
                </Text>
              </View>
              <Button
                label="Remove"
                variant="ghost"
                size="sm"
                disabled={busy}
                onPress={() => setRemoval({ userId: m.userId, label: `@${m.username}` })}
                accessibilityLabel={`Remove @${m.username} from ${org.name}`}
                style={styles.removeBtn}
              />
            </View>
          ))}
        </View>

        {org.pending.length > 0 ? (
          <>
            <SectionLabel>Invited by email ({org.pending.length})</SectionLabel>
            <View style={styles.card}>
              {org.pending.map((p) => (
                <View key={p.email} style={styles.memberRow}>
                  <View style={styles.festivalBody}>
                    <Text style={styles.memberName}>{p.email}</Text>
                    <Text style={styles.hint}>
                      {labelCase(p.role)}
                      {p.expired ? ' · Expired: they can no longer join with this invitation. Add them again to send a new one.' : ''}
                    </Text>
                  </View>
                  <Button
                    label="Remove"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onPress={() => setRemoval({ email: p.email, label: p.email })}
                    accessibilityLabel={`Remove the invite for ${p.email}`}
                    style={styles.removeBtn}
                  />
                </View>
              ))}
            </View>
          </>
        ) : null}

        <SectionLabel>Add a member</SectionLabel>
        <View style={styles.card}>
          <LabeledTextInput
            label="Member email"
            value={email}
            onChangeText={setEmail}
            placeholder="name@venue.example"
            autoCapitalize="none"
            keyboardType="email-address"
            maxLength={254}
          />
          <View style={styles.actions} accessibilityRole="radiogroup" accessibilityLabel="Role">
            {ROLES.map((r) => (
              <AppPressable
                key={r.value}
                style={[styles.chip, role === r.value && styles.chipActive]}
                activeOpacity={0.7}
                onPress={() => setRole(r.value)}
                accessibilityRole="radio"
                accessibilityState={{ checked: role === r.value }}
                accessibilityLabel={`Role: ${r.label}`}
              >
                <Text style={[styles.chipText, role === r.value && styles.chipTextActive]}>{r.label}</Text>
              </AppPressable>
            ))}
          </View>
          <Button
            label="Add member"
            disabled={busy || !email.trim()}
            onPress={() => void addMember()}
            accessibilityLabel={`Add a member to ${org.name}`}
          />
        </View>

        <SectionLabel>Festivals ({ownFestivals.length})</SectionLabel>
        <View style={styles.card}>
          {ownFestivals.length === 0 ? <Text style={styles.hint}>No festivals yet.</Text> : null}
          {ownFestivals.map((f) => (
            <View key={f.id} style={styles.memberRow}>
              <View style={styles.festivalBody}>
                <Text style={styles.memberName}>{f.name}</Text>
                <Text style={styles.hint}>{organizerFestivalStatus(f).chip}</Text>
              </View>
              <Button
                label="Hand back"
                variant="ghost"
                size="sm"
                disabled={busy}
                onPress={() => setFestivalAction({ kind: 'handback', id: f.id, name: f.name })}
                accessibilityLabel={`Hand ${f.name} back to Festie`}
                style={styles.removeBtn}
              />
            </View>
          ))}
        </View>
        {org.status !== 'active' ? (
          <Text style={styles.hint}>Activate the organization to move a festival into it.</Text>
        ) : (
          <View style={styles.card}>
            <Button
              label={moveOpen ? 'Close festival list' : 'Move a festival here'}
              variant="secondary"
              disabled={busy}
              onPress={openMove}
            />
            {moveOpen ? (
              allFestivals === null ? (
                festivalsFailed ? (
                  <>
                    <Text style={[styles.hint, styles.failedText]} accessibilityRole="alert" accessibilityLiveRegion="polite">
                      Couldn't load the festival list.
                    </Text>
                    <Button label="Try again" variant="secondary" size="sm" onPress={loadFestivals} />
                  </>
                ) : (
                  <Text style={styles.hint} accessibilityLiveRegion="polite">
                    Loading festivals…
                  </Text>
                )
              ) : movable.length === 0 ? (
                <Text style={styles.hint}>No other festivals to move.</Text>
              ) : (
                movable.map((f) => (
                  <View key={f.id} style={styles.memberRow}>
                    <View style={styles.festivalBody}>
                      <Text style={styles.memberName}>{f.name}</Text>
                      <Text style={styles.hint}>{f.published ? 'Live. It stays live after the move.' : 'Draft.'}</Text>
                    </View>
                    <Button
                      label="Move"
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onPress={() => setFestivalAction({ kind: 'move', id: f.id, name: f.name })}
                      accessibilityLabel={`Move ${f.name} to ${org.name}`}
                      style={styles.removeBtn}
                    />
                  </View>
                ))
              )
            ) : null}
          </View>
        )}
      </ScrollView>

      <ConfirmDialog
        visible={!!confirm}
        busy={busy}
        title={confirm === 'suspend' ? `Suspend ${org.name}?` : `Activate ${org.name}?`}
        message={
          confirm === 'suspend'
            ? 'Its members cannot save changes. Its live festivals stay visible to attendees.'
            : 'Its members can save changes again.'
        }
        confirmLabel={confirm === 'suspend' ? 'Suspend' : 'Activate'}
        destructive={confirm === 'suspend'}
        onConfirm={() => void runStatus()}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        visible={confirmVerify}
        busy={busy}
        title={verified ? `Remove verification from ${org.name}?` : `Verify ${org.name}?`}
        message={
          verified
            ? 'Its next festivals need review before they go live.'
            : 'A verified organization publishes its festivals without review.'
        }
        confirmLabel={verified ? 'Remove verification' : 'Verify'}
        destructive={verified}
        onConfirm={() => void toggleVerified()}
        onCancel={() => setConfirmVerify(false)}
      />
      <ConfirmDialog
        visible={!!festivalAction && !(busy && reauthed)}
        busy={busy}
        title={
          festivalAction?.kind === 'handback'
            ? `Hand ${festivalAction.name} back to Festie?`
            : `Move ${festivalAction?.name ?? ''} to ${org.name}?`
        }
        message={
          festivalAction?.kind === 'handback'
            ? `Only Festie admins can edit it again. ${org.name} loses access to it.`
            : 'Its members can then edit it. Nothing else changes.'
        }
        confirmLabel={festivalAction?.kind === 'handback' ? 'Hand back' : 'Move festival'}
        destructive={festivalAction?.kind === 'handback'}
        onConfirm={() => void runFestivalAction()}
        onCancel={() => setFestivalAction(null)}
      />
      <ConfirmDialog
        visible={!!removal && !(busy && reauthed)}
        busy={busy}
        title={`Remove ${removal?.label ?? ''}?`}
        message={`They lose access to ${org.name}. You can add them again below.`}
        confirmLabel="Remove"
        destructive
        onConfirm={() => void runRemoval()}
        onCancel={() => setRemoval(null)}
      />
      {reauthDialog}
      {header}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.colors.bg.primary },
  scroll: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[4],
    gap: t.spacing[2],
  },
  card: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    padding: t.spacing[4],
    gap: t.spacing[2],
  },
  name: { ...typeStyle('title', 600), color: t.colors.text.primary },
  sub: { ...typeStyle('body'), color: t.colors.text.secondary },
  hint: { ...typeStyle('caption'), color: t.colors.text.muted },
  failedText: { color: t.colors.text.danger },
  suspendBlock: { gap: t.spacing[2] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[3] },
  flexBtn: { flex: 1, minHeight: 44 },
  memberRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing[2] },
  memberName: { ...typeStyle('body'), color: t.colors.text.primary, flexShrink: 1 },
  removeBtn: { minHeight: 44 },
  festivalBody: { flex: 1, gap: t.spacing[1] },
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.primary,
  },
  chipActive: { borderColor: t.colors.accent.aqua },
  chipText: { ...typeStyle('label'), color: t.colors.text.secondary },
  chipTextActive: { color: t.colors.accent.aqua },
}));
