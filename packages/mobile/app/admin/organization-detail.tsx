import { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  fetchOrganization,
  mapErrorToUserMessage,
  setOrganizationStatus,
  type AdminOrganizationDetail,
} from '@festie/shared/services';
import { useAuthStore } from '@festie/shared/stores';
import { orgStatusLabel, pluralize } from '@festie/shared/utils';
import SectionLabel from '../../components/SectionLabel';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import Button from '../../components/Button';
import { ConfirmDialog, LabeledTextInput } from '../../components/admin';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';

/**
 * Admin — one organization. The native mirror of the web AdminOrganizationDetail
 * (packages/web/src/components/admin/AdminOrganizationDetail.tsx), limited to
 * what the owner asked for: status, members and Activate / Suspend.
 *
 *   GET /admin/organizations/:id         → detail (members, pending invites, usage)
 *   PUT /admin/organizations/:id/status  → { status, reason? }
 *
 * Suspend needs a reason (it stays in the audit log) and a confirm step. Hidden
 * when ORGANIZER_PLATFORM_ENABLED is off (user.organizerPlatform === false).
 *
 * Route: /admin/organization-detail?id=.
 */

const TITLE = 'Organization';

export default function AdminOrganizationDetailScreen() {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const organizerPlatform = useAuthStore((s) => s.user?.organizerPlatform);
  const { id } = useLocalSearchParams<{ id?: string }>();

  const [org, setOrg] = useState<AdminOrganizationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ text: string; error: boolean } | null>(null);
  const [suspending, setSuspending] = useState(false);
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState<'activate' | 'suspend' | null>(null);

  const enabled = isAdmin && organizerPlatform !== false && !!id;

  const load = useCallback(async () => {
    if (!id) return;
    setError(false);
    try {
      setOrg(await fetchOrganization(id));
    } catch {
      setError(true);
    }
  }, [id]);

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
      setBanner({ text: status === 'suspended' ? 'Organization is suspended.' : 'Organization is active.', error: false });
      setSuspending(false);
      setReason('');
      await load();
    } catch (err) {
      setBanner({ text: mapErrorToUserMessage(err, "Couldn't change the status. Try again."), error: true });
    } finally {
      setConfirm(null);
      setBusy(false);
    }
  }, [id, confirm, reason, load]);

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

  if (error || !org) {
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

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(t.spacing[6], insets.bottom + t.spacing[2]) }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {banner ? (
          <View style={[styles.banner, banner.error ? styles.bannerError : styles.bannerOk]}>
            <Text style={[styles.bannerText, banner.error && styles.bannerTextError]}>{banner.text}</Text>
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.name}>{org.name}</Text>
          <Text style={styles.sub}>
            {org.kind}. Status: {orgStatusLabel(org.status)}.{' '}
            {verified ? 'Verified: it publishes without review.' : 'Not verified: every first publish needs review.'}
          </Text>
          {org.website ? <Text style={styles.hint}>{org.website}</Text> : null}
          <Text style={styles.hint}>
            {pluralize(org.usage.festivals, 'festival')} ({pluralize(org.usage.drafts, 'draft')}).{' '}
            {pluralize(org.usage.announcementsThisMonth, 'announcement')} this month.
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

        <SectionLabel>Members ({org.members.length})</SectionLabel>
        <View style={styles.card}>
          {org.members.length === 0 ? <Text style={styles.hint}>No members yet.</Text> : null}
          {org.members.map((m) => (
            <View key={m.userId} style={styles.memberRow}>
              <Text style={styles.memberName} numberOfLines={1}>
                @{m.username}
              </Text>
              <Text style={styles.hint}>
                {m.role}
                {m.active ? '' : ' · inactive'}
              </Text>
            </View>
          ))}
        </View>

        {org.pending.length > 0 ? (
          <>
            <SectionLabel>Invited by email ({org.pending.length})</SectionLabel>
            <View style={styles.card}>
              {org.pending.map((p) => (
                <View key={p.email} style={styles.memberRow}>
                  <Text style={styles.memberName} numberOfLines={1}>
                    {p.email}
                  </Text>
                  <Text style={styles.hint}>
                    {p.role}
                    {p.expired ? ' · expired' : ''}
                  </Text>
                </View>
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>

      <ConfirmDialog
        visible={!!confirm && !busy}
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
  suspendBlock: { gap: t.spacing[2] },
  actions: { flexDirection: 'row', gap: t.spacing[3] },
  flexBtn: { flex: 1, minHeight: 44 },
  memberRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing[2] },
  memberName: { ...typeStyle('body'), color: t.colors.text.primary, flexShrink: 1 },
  banner: {
    borderRadius: t.radii.default,
    borderWidth: 1,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    backgroundColor: t.colors.bg.secondary,
  },
  bannerOk: { borderColor: t.colors.accent.aqua },
  bannerError: { borderColor: t.colors.accent.coral },
  bannerText: { ...typeStyle('body'), color: t.colors.text.primary },
  bannerTextError: { color: t.colors.text.danger },
}));
