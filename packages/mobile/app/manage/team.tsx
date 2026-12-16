import { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, Linking } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { mapErrorToUserMessage, withReauth } from '@festie/shared/services';
import {
  addManageMember,
  changeManageMemberRole,
  fetchManageOrganization,
  isOrgOwner,
  removeManageInvitation,
  removeManageMember,
  type ManageOrganizationDetail,
  type OrgRole,
} from '@festie/shared/services/organizer';
import {
  MANAGE_TEAM_COPY as COPY,
  TEAM_EMAIL_PATTERN,
  TEAM_ROLES,
  TEAM_ROLE_LABEL,
  TEAM_ROLE_TEXT,
  canChangeTeamMember,
} from '@festie/shared/constants/manageTeamCopy';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import AppPressable from '../../components/AppPressable';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import TextField from '../../components/TextField';
import ConfirmDialog from '../../components/admin/ConfirmDialog';
import { ModalSelect } from '../../components/admin/AdminFields';
import { useReauthPrompt } from '../../components/admin/ReauthDialog';
import { useUnsavedGuard } from '../../components/admin/useUnsavedGuard';
import { makeStyles, typeStyle } from '../../hooks/useTokens';

/**
 * Organizer team on mobile: members, pending invitations and the add-member form of one organization. It ports
 * web ManageTeam without the profile section. Only an owner (or the platform admin) sees the controls; everyone
 * else reads. Every removal asks first, and a typed email guards the back gesture.
 */

const SCREEN_OPTIONS = { title: COPY.title, headerShown: true } as const;
const ROLE_OPTIONS = TEAM_ROLES.map((r) => ({ label: r.label, value: r.value }));

type Pending = { title: string; message: string; done: string; run: () => Promise<unknown> };

export default function ManageTeamScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { orgId } = useLocalSearchParams<{ orgId?: string }>();
  const { ask, reauthDialog } = useReauthPrompt();

  const [detail, setDetail] = useState<ManageOrganizationDetail | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<OrgRole>('editor');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const [roleFailedFor, setRoleFailedFor] = useState<string | null>(null);

  const { leaveDialog } = useUnsavedGuard(email.trim() !== '');

  const load = useCallback(async () => {
    if (!orgId) return;
    setLoadError(null);
    try {
      setDetail(await fetchManageOrganization(orgId));
    } catch (error) {
      setLoadError(error);
    }
  }, [orgId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once fetch of the organization team.
    void load();
  }, [load]);

  // Runs one change behind the password check. null means the prompt was cancelled. Returns true on success.
  const act = async <T,>(run: () => Promise<T>, done: string | ((result: T) => string), fail: string) => {
    setBusy(true);
    setNote(null);
    try {
      const result = await withReauth(run, ask, { retryWrongPassword: true });
      if (result === null) return false;
      setNote({ text: typeof done === 'function' ? done(result) : done, error: false });
      await load();
      return true;
    } catch (error) {
      setNote({ text: mapErrorToUserMessage(error, fail), error: true });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const shell = (children: React.ReactNode) => (
    <View style={styles.screen}>
      <Stack.Screen options={SCREEN_OPTIONS} />
      {children}
    </View>
  );

  if (loadError) {
    return shell(
      <LoadErrorState
        title={COPY.loadError.title}
        message={mapErrorToUserMessage(loadError, COPY.loadError.fallback)}
        action={{ label: RETRY_LABEL, onPress: () => void load() }}
      />,
    );
  }
  if (!detail) return shell(<LoadingState label={COPY.loading} />);

  const isOwner = isOrgOwner(detail.role);
  const suspended = detail.status === 'suspended';
  const canManage = isOwner && detail.status === 'active';
  const emailInvalid = tried && !TEAM_EMAIL_PATTERN.test(email.trim());
  const owners = detail.members.filter((m) => m.role === 'owner' && m.active).flatMap((m) => (m.name ? [m.name] : []));
  const orgId0 = detail.id;

  const addMember = async () => {
    const address = email.trim().toLowerCase();
    setTried(true);
    if (!TEAM_EMAIL_PATTERN.test(address)) return;
    await act(
      async () => {
        const added = await addManageMember(orgId0, { email: address, role });
        setEmail('');
        setTried(false);
        return added;
      },
      (added) => (added.emailed === false ? COPY.addedNoEmail : COPY.added),
      COPY.addFailed,
    );
  };

  const changeRole = async (userId: string, next: string) => {
    const ok = await act(() => changeManageMemberRole(orgId0, userId, next as OrgRole), COPY.roleChanged, COPY.roleChangeFailed);
    setRoleFailedFor(ok ? null : userId);
  };

  const confirm = async () => {
    if (!pending) return;
    const { run, done } = pending;
    setPending(null);
    await act(run, done, COPY.actionFailed);
  };

  return shell(
    <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
      <Text style={styles.heading} accessibilityRole="header">
        {detail.displayName || detail.name}
      </Text>
      <Text style={styles.meta}>
        {COPY.youAre(detail.role)} {!isOwner ? COPY.ownersOnly(detail.name, owners) : ''}
      </Text>
      {suspended ? (
        <View accessibilityRole="alert">
          <Text style={styles.warning}>{COPY.suspended}</Text>
          <AppPressable style={styles.button} accessibilityRole="link" onPress={() => void Linking.openURL('mailto:support@festie.us').catch(() => undefined)}>
            <Text style={styles.buttonText}>{COPY.contactFestie}</Text>
          </AppPressable>
        </View>
      ) : null}
      {note ? (
        <Text style={note.error ? styles.error : styles.body} accessibilityRole="alert">
          {note.text}
        </Text>
      ) : null}

      <Text style={styles.label} accessibilityRole="header">
        {COPY.members(detail.members.length)}
      </Text>
      {(Object.keys(TEAM_ROLE_TEXT) as OrgRole[]).map((r) => (
        <Text key={r} style={styles.meta}>
          {TEAM_ROLE_TEXT[r]}
        </Text>
      ))}
      {detail.members.map((m) => {
        const label = m.name ?? m.email ?? COPY.teammate;
        const editable = canChangeTeamMember(canManage, m.role);
        return (
          <View key={m.userId} style={styles.card}>
            <Text style={styles.cardTitle}>{label}</Text>
            {m.name && m.email ? <Text style={styles.meta}>{m.email}</Text> : null}
            <Text style={styles.meta}>
              {TEAM_ROLE_LABEL[m.role]}. {COPY.addedBy(m.addedBy, m.active)}
            </Text>
            {editable ? (
              <>
                <ModalSelect
                  label={COPY.roleLabel}
                  accessibilityLabel={COPY.roleOf(label)}
                  value={m.role}
                  options={ROLE_OPTIONS}
                  editable={!busy}
                  onSelect={(next) => {
                    if (next !== m.role) void changeRole(m.userId, next);
                  }}
                />
                {roleFailedFor === m.userId ? (
                  <Text style={styles.error} accessibilityRole="alert">
                    {COPY.roleNotChanged(TEAM_ROLE_LABEL[m.role])}
                  </Text>
                ) : null}
                <AppPressable
                  style={styles.button}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={COPY.removeA11y(label)}
                  onPress={() =>
                    setPending({
                      title: COPY.removeTitle(label),
                      message: COPY.removeMemberBody(detail.name),
                      done: COPY.removedMember(label),
                      run: () => removeManageMember(orgId0, m.userId),
                    })
                  }
                >
                  <Text style={styles.buttonText}>{COPY.remove}</Text>
                </AppPressable>
              </>
            ) : null}
          </View>
        );
      })}

      {isOwner && detail.pending.length > 0 ? (
        <>
          <Text style={styles.label} accessibilityRole="header">
            {COPY.waiting(detail.pending.length)}
          </Text>
          {detail.pending.map((p) => (
            <View key={p.email} style={styles.card}>
              <Text style={styles.cardTitle}>{p.email}</Text>
              <Text style={styles.meta}>
                {COPY.invitationRole(p.role)}. {COPY.invitationAddedBy(p.addedBy)} {p.expired ? COPY.invitationExpired : COPY.invitationLive}
              </Text>
              {canChangeTeamMember(canManage, p.role) ? (
                <AppPressable
                  style={styles.button}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={COPY.removeInvitationA11y(p.email)}
                  onPress={() =>
                    setPending({
                      title: COPY.removeTitle(p.email),
                      message: COPY.removeInvitationBody,
                      done: COPY.removedInvitation(p.email),
                      run: () => removeManageInvitation(orgId0, p.email),
                    })
                  }
                >
                  <Text style={styles.buttonText}>{COPY.remove}</Text>
                </AppPressable>
              ) : null}
            </View>
          ))}
        </>
      ) : null}

      {canManage ? (
        <View style={styles.card}>
          <Text style={styles.label} accessibilityRole="header">
            {COPY.addForm}
          </Text>
          <TextField
            label={COPY.emailLabel}
            value={email}
            onChangeText={setEmail}
            placeholder={COPY.emailPlaceholder}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={254}
            error={emailInvalid ? COPY.emailInvalid : undefined}
          />
          <ModalSelect label={COPY.roleLabel} value={role} options={ROLE_OPTIONS} onSelect={(v) => setRole(v as OrgRole)} />
          <AppPressable
            style={[styles.button, styles.buttonActive]}
            disabled={busy || !email.trim()}
            accessibilityRole="button"
            accessibilityLabel={COPY.addMember}
            onPress={() => void addMember()}
          >
            <Text style={styles.buttonText}>{COPY.addMember}</Text>
          </AppPressable>
        </View>
      ) : null}
      {isOwner && detail.status === 'pending' ? <Text style={styles.meta}>{COPY.pendingApproval}</Text> : null}

      <ConfirmDialog
        visible={!!pending}
        busy={busy}
        title={pending?.title ?? ''}
        message={pending?.message ?? ''}
        confirmLabel={COPY.remove}
        destructive
        onConfirm={() => void confirm()}
        onCancel={() => setPending(null)}
      />
      {reauthDialog}
      {leaveDialog}
    </ScrollView>,
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.colors.bg.primary },
  scroll: { width: '100%', maxWidth: 600, alignSelf: 'center', padding: t.spacing[4], gap: t.spacing[3] },
  heading: { ...typeStyle('heading'), color: t.colors.text.primary },
  label: { ...typeStyle('label', 600), color: t.colors.text.primary },
  card: { borderWidth: 1, borderColor: t.colors.border.default, borderRadius: 12, padding: t.spacing[4], gap: t.spacing[2] },
  cardTitle: { ...typeStyle('body', 600), color: t.colors.text.primary },
  meta: { ...typeStyle('caption'), color: t.colors.text.muted },
  body: { ...typeStyle('body'), color: t.colors.text.primary },
  warning: { ...typeStyle('body'), color: t.colors.text.primary },
  error: { ...typeStyle('body'), color: t.colors.text.danger },
  button: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: t.spacing[4],
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  buttonActive: { backgroundColor: t.colors.bg.card },
  buttonText: { ...typeStyle('body', 600), color: t.colors.text.primary },
}));
