import { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { fetchManageOrganization, updateManageOrganization, type ManageOrganizationDetail } from '@festie/shared/services/organizer';
import { MANAGE_PROFILE_COPY as COPY } from '@festie/shared/constants/manageActivityCopy';
import { useUIStore } from '@festie/shared/stores';
import { useUnsavedGuard } from '../../components/admin/useUnsavedGuard';
import Button from '../../components/Button';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import TextField from '../../components/TextField';
import { makeStyles, typeStyle } from '../../hooks/useTokens';

/**
 * Organizer profile on mobile (?orgId=): ports web ManageOrgProfile with the same fields and checks. An owner of
 * an organization that is not suspended edits; everyone else reads. The web page has no logo upload, so neither does this.
 */

const SCREEN_OPTIONS = { title: COPY.title, headerShown: true } as const;

const validWebsite = (value: string) => {
  try {
    return /^https?:$/.test(new URL(value).protocol);
  } catch {
    return false;
  }
};
const orNull = (value: string) => (value.trim() === '' ? null : value.trim());

const profileErrors = (v: { name: string; displayName: string; contactEmail: string; website: string }, nameLocked: boolean) => ({
  name: !nameLocked && v.name.trim().length < 2 ? COPY.errors.name : '',
  displayName: v.displayName.trim() !== '' && v.displayName.trim().length < 2 ? COPY.errors.displayName : '',
  contactEmail: v.contactEmail.trim() !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.contactEmail.trim()) ? COPY.errors.contactEmail : '',
  website: v.website.trim() !== '' && !validWebsite(v.website.trim()) ? COPY.errors.website : '',
});

function ProfileForm({ organization, onSaved }: { organization: ManageOrganizationDetail; onSaved: () => Promise<void> }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const canEdit = organization.role === 'owner' && organization.status !== 'suspended';
  const nameLocked = organization.verified;
  const [name, setName] = useState(organization.name);
  const [displayName, setDisplayName] = useState(organization.displayName ?? '');
  const [contactEmail, setContactEmail] = useState(organization.contactEmail ?? '');
  const [website, setWebsite] = useState(organization.website ?? '');
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);

  // A refetch can bring values another owner saved. Take them while the form is untouched; keep the typed draft otherwise.
  const server = { name: organization.name, displayName: organization.displayName ?? '', contactEmail: organization.contactEmail ?? '', website: organization.website ?? '' };
  const serverKey = JSON.stringify(server);
  const formKey = JSON.stringify({ name, displayName, contactEmail, website });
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

  const errors = profileErrors({ name, displayName, contactEmail, website }, nameLocked);
  const hasErrors = Object.values(errors).some(Boolean);
  const shown = (field: keyof typeof errors) => (tried ? errors[field] : '');

  const save = async () => {
    setTried(true);
    if (hasErrors) return;
    setBusy(true);
    try {
      await updateManageOrganization(organization.id, {
        // A locked name stays out of the save: support may have renamed it since this page loaded.
        ...(nameLocked ? {} : { name: name.trim() }),
        displayName: orNull(displayName),
        contactEmail: orNull(contactEmail),
        website: orNull(website),
      });
      // Show what was saved: the server keeps the trimmed text, so a padded draft would read as someone else's change.
      if (!nameLocked) setName(name.trim());
      setDisplayName(displayName.trim());
      setContactEmail(contactEmail.trim());
      setWebsite(website.trim());
      useUIStore.getState().showToast(COPY.saved, { kind: 'success' });
      await onSaved();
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
      <TextField label={COPY.name} value={name} onChangeText={setName} editable={!nameLocked} maxLength={80} error={shown('name')} autoCapitalize="words" />
      {nameLocked ? <Text style={styles.meta}>{COPY.nameLockedHint}</Text> : null}
      <TextField label={COPY.displayName} value={displayName} onChangeText={setDisplayName} maxLength={80} error={shown('displayName')} accessibilityHint={COPY.displayNameHint} />
      <Text style={styles.meta}>{COPY.displayNameHint}</Text>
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
      />
      <Text style={styles.meta}>{COPY.contactEmailHint}</Text>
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
      />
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

  let body: React.ReactNode;
  if (organization) body = <ProfileForm organization={organization} onSaved={load} />;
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
  scroll: { width: '100%', maxWidth: 600, alignSelf: 'center', padding: t.spacing[4], gap: t.spacing[2] },
  card: { borderWidth: 1, borderColor: t.colors.border.default, borderRadius: 12, padding: t.spacing[3], gap: t.spacing[1] },
  body: { ...typeStyle('body'), color: t.colors.text.primary },
  meta: { ...typeStyle('caption'), color: t.colors.text.muted },
}));
