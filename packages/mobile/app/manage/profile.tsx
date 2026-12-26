import { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { mapErrorToUserMessage } from '@festie/shared/services';
import {
  fetchManageOrganization,
  isOrgOwner,
  profileErrors,
  profileFormFrom,
  profilePatch,
  updateManageOrganization,
  type ManageOrganizationDetail,
} from '@festie/shared/services/organizer';
import { MANAGE_PROFILE_COPY as COPY } from '@festie/shared/constants/manageActivityCopy';
import { useUIStore } from '@festie/shared/stores';
import { useUnsavedGuard } from '../../components/admin/useUnsavedGuard';
import Button from '../../components/Button';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import TextField from '../../components/TextField';
import { useAnnounceIos } from '../../hooks/useAnnounce';
import { makeStyles, typeStyle } from '../../hooks/useTokens';

/**
 * Organizer profile on mobile (?orgId=): ports web ManageOrgProfile with the same fields and checks. An owner of
 * an organization that is not suspended edits; everyone else reads. The web page has no logo upload, so neither does this.
 */

const SCREEN_OPTIONS = { title: COPY.title, headerShown: true } as const;

type Saved = ReturnType<typeof profilePatch>;

function ProfileForm({ organization, onSaved }: { organization: ManageOrganizationDetail; onSaved: (saved: Saved) => Promise<void> }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const canEdit = isOrgOwner(organization.role) && organization.status !== 'suspended';
  const nameLocked = organization.verified;
  const server = profileFormFrom(organization);
  const [name, setName] = useState(server.name);
  const [displayName, setDisplayName] = useState(server.displayName);
  const [contactEmail, setContactEmail] = useState(server.contactEmail);
  const [website, setWebsite] = useState(server.website);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  // Changes on every save so VoiceOver repeats an error that did not change.
  const [attempt, setAttempt] = useState(0);

  // A refetch can bring values another owner saved. Take them while the form is untouched; keep the typed draft otherwise.
  const form = { name, displayName, contactEmail, website };
  const serverKey = JSON.stringify(server);
  const formKey = JSON.stringify(form);
  const [base, setBase] = useState(serverKey);
  const applyServer = () => {
    setName(server.name);
    setDisplayName(server.displayName);
    setContactEmail(server.contactEmail);
    setWebsite(server.website);
    setBase(serverKey);
  };
  if (serverKey !== base && (formKey === base || formKey === serverKey)) applyServer();
  const changedElsewhere = serverKey !== base;
  const dirty = canEdit && formKey !== serverKey;
  const { leaveDialog } = useUnsavedGuard(dirty);

  const errors = profileErrors(form, nameLocked);
  const hasErrors = Object.values(errors).some(Boolean);
  const shown = (field: keyof typeof errors) => (tried ? errors[field] : '');
  useAnnounceIos(tried ? Object.values(errors).find(Boolean) : null, attempt);
  useAnnounceIos(changedElsewhere ? COPY.changedElsewhere : null);

  const save = async () => {
    setTried(true);
    setAttempt((n) => n + 1);
    if (hasErrors) return;
    setBusy(true);
    try {
      const saved = profilePatch(form, nameLocked);
      await updateManageOrganization(organization.id, saved);
      // Show what was saved: the server keeps the trimmed text, so a padded draft would read as someone else's change.
      if (!nameLocked) setName(name.trim());
      setDisplayName(displayName.trim());
      setContactEmail(contactEmail.trim());
      setWebsite(website.trim());
      setTried(false);
      useUIStore.getState().showToast(COPY.saved, { kind: 'success' });
      await onSaved(saved);
    } catch (err) {
      useUIStore.getState().showToast(mapErrorToUserMessage(err, COPY.saveFailed), { kind: 'error', durationMs: 5000 });
    } finally {
      setBusy(false);
    }
  };

  if (!canEdit) {
    const rows: [string, string | null][] = [
      [COPY.name, organization.name],
      [COPY.displayName, organization.displayName],
      [COPY.contactEmail, organization.contactEmail],
      [COPY.website, organization.website],
    ];
    return (
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 24 }]}>
        {rows.map(([label, value]) =>
          value ? (
            <View key={label} style={styles.card}>
              <Text style={styles.meta}>{label}</Text>
              <Text style={styles.body} selectable>
                {value}
              </Text>
            </View>
          ) : null,
        )}
        <Text style={styles.meta}>{COPY.readOnlyHint}</Text>
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
      <View style={styles.field}>
        <TextField label={COPY.name} value={name} onChangeText={setName} editable={!nameLocked} maxLength={80} error={shown('name')} autoCapitalize="words" style={styles.input} />
        {nameLocked ? <Text style={styles.meta}>{COPY.nameLockedHint}</Text> : null}
      </View>
      <View style={styles.field}>
        <TextField label={COPY.displayName} value={displayName} onChangeText={setDisplayName} maxLength={80} error={shown('displayName')} accessibilityHint={COPY.displayNameHint} style={styles.input} />
        <Text style={styles.meta}>{COPY.displayNameHint}</Text>
      </View>
      <View style={styles.field}>
        <TextField
          label={COPY.contactEmail}
          value={contactEmail}
          onChangeText={setContactEmail}
          maxLength={254}
          error={shown('contactEmail')}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityHint={COPY.contactEmailHint}
          style={styles.input}
        />
        <Text style={styles.meta}>{COPY.contactEmailHint}</Text>
      </View>
      <View style={styles.field}>
        <TextField
          label={COPY.website}
          value={website}
          onChangeText={setWebsite}
          maxLength={2048}
          error={shown('website')}
          placeholder="https://"
          keyboardType="url"
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.input}
        />
      </View>
      {changedElsewhere ? (
        <View accessibilityRole="alert" style={styles.card}>
          <Text style={styles.body}>{COPY.changedElsewhere}</Text>
          <Button label={COPY.reloadTheirs} variant="secondary" size="sm" onPress={applyServer} />
        </View>
      ) : null}
      <Button label={COPY.save} loadingLabel={COPY.saving} loading={busy} onPress={() => void save()} />
      {dirty ? <Text style={styles.meta}>{COPY.unsaved}</Text> : null}
      {leaveDialog}
    </ScrollView>
  );
}

export default function ManageProfileScreen() {
  const styles = useStyles();
  const { orgId } = useLocalSearchParams<{ orgId?: string }>();
  const [organization, setOrganization] = useState<ManageOrganizationDetail | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    if (!orgId) return;
    setError(null);
    try {
      setOrganization(await fetchManageOrganization(orgId));
    } catch (err) {
      setError(err);
    }
  }, [orgId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once fetch of the organization.
    void load();
  }, [load]);

  // The saved values count at once: the reload can fail, and Back must not ask about saved work.
  const onSaved = (saved: Saved) => {
    setOrganization((shown) => shown && { ...shown, ...saved });
    return load();
  };

  let body: React.ReactNode;
  if (organization) body = <ProfileForm organization={organization} onSaved={onSaved} />;
  else if (error || !orgId) {
    body = (
      <LoadErrorState
        title={COPY.loadError.title}
        message={mapErrorToUserMessage(error, COPY.loadError.fallback)}
        action={{ label: COPY.retry, onPress: () => void load() }}
      />
    );
  } else body = <LoadingState label={COPY.loading} />;

  return (
    <View style={styles.screen}>
      <Stack.Screen options={SCREEN_OPTIONS} />
      {body}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.colors.bg.primary },
  scroll: { width: '100%', maxWidth: 600, alignSelf: 'center', padding: t.spacing[4], gap: t.spacing[4] },
  field: { gap: t.spacing[1] },
  input: { marginBottom: 0 },
  card: { borderWidth: 1, borderColor: t.colors.border.default, borderRadius: 12, padding: t.spacing[3], gap: t.spacing[1] },
  body: { ...typeStyle('body'), color: t.colors.text.primary },
  meta: { ...typeStyle('caption'), color: t.colors.text.muted },
}));
