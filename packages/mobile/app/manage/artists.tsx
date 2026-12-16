import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { artistTitle, changedArtistFrom, type AdminArtistRow } from '@festie/shared/services/adminArtists';
import { describeSuggestedChanges } from '@festie/shared/services/adminArtistSuggestions';
import {
  canEditOrgFestival,
  createManageArtist,
  fetchManageArtistSuggestions,
  fetchManageMe,
  searchManageArtists,
  updateManageArtist,
  type ManageArtistSuggestion,
  type ManageOrganization,
} from '@festie/shared/services/organizer';
import { MANAGE_ARTISTS_COPY as COPY } from '@festie/shared/constants/manageArtistsCopy';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { isSafeExternalUrl, platformLabel } from '@festie/shared/utils';
import AppPressable from '../../components/AppPressable';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import { LabeledTextInput } from '../../components/admin/AdminFields';
import { useUnsavedGuard } from '../../components/admin/useUnsavedGuard';
import { makeStyles, typeStyle } from '../../hooks/useTokens';

/**
 * Organizer Artists on mobile (the web ManageArtists screen, minus name matching): search, create, edit, and the
 * verdicts on the suggestions the organization sent (routes/manage-artists.ts). The server decides whether an edit
 * saves at once or becomes a suggestion for an admin. Organizers cannot merge, so there is no merge panel.
 *
 *   ?orgId=<organization id>
 */

const SCREEN_OPTIONS = { title: COPY.title, headerShown: true } as const;
/** Typing in the search box waits this long, so a name is one request, not one per key. */
const SEARCH_DELAY_MS = 300;
const SEARCH_LIMIT = 20; // the server's default page (routes/manage-artists.ts)
const SUGGESTIONS_SHOWN = 10;

// https only, like the server's link check: a bare "javascript:" or "ftp:" address is refused before it is sent.
const validLink = (value: string) => isSafeExternalUrl(value);

const day = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? '' : new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

type Note = { text: string; error?: boolean };

export default function ManageArtistsScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { orgId } = useLocalSearchParams<{ orgId?: string }>();

  const [organization, setOrganization] = useState<ManageOrganization | null | undefined>(undefined);
  const [orgError, setOrgError] = useState<unknown>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<AdminArtistRow[] | null>(null);
  const [foundError, setFoundError] = useState<unknown>(null);
  const [suggestions, setSuggestions] = useState<ManageArtistSuggestion[] | null>(null);
  const [suggestionsError, setSuggestionsError] = useState<unknown>(null);
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState<AdminArtistRow | null>(null);
  const [draft, setDraft] = useState({ name: '', label: '', addLink: '' });
  const [editTried, setEditTried] = useState(false);
  const [newName, setNewName] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newLink, setNewLink] = useState('');
  const [createTried, setCreateTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);

  const loadOrganization = useCallback(async () => {
    setOrgError(null);
    try {
      const me = await fetchManageMe();
      setOrganization(me.organizations.find((o) => o.id === orgId) ?? null);
    } catch (error) {
      setOrgError(error);
    }
  }, [orgId]);

  // Each search takes a number. A reply that arrives after a newer search started is dropped.
  const latestSearch = useRef(0);
  const search = useCallback(async (text: string) => {
    const mine = ++latestSearch.current;
    setFoundError(null);
    try {
      const list = await searchManageArtists(text);
      if (mine === latestSearch.current) setFound(list);
    } catch (error) {
      if (mine === latestSearch.current) setFoundError(error);
    }
  }, []);

  const loadSuggestions = useCallback(async () => {
    setSuggestionsError(null);
    try {
      setSuggestions(await fetchManageArtistSuggestions());
    } catch (error) {
      setSuggestionsError(error);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once fetch of the member's organizations.
    void loadOrganization();
  }, [loadOrganization]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once fetch of the suggestions.
    void loadSuggestions();
  }, [loadSuggestions]);
  useEffect(() => {
    const timer = setTimeout(() => void search(q.trim()), q.trim() ? SEARCH_DELAY_MS : 0);
    return () => clearTimeout(timer);
  }, [q, search]);

  const refresh = () => Promise.all([search(q.trim()), loadSuggestions()]);

  const dirty =
    (!!editing && (draft.name.trim() !== editing.name || draft.label.trim() !== editing.label || draft.addLink.trim() !== '')) ||
    newName.trim() !== '' ||
    newLabel.trim() !== '' ||
    newLink.trim() !== '';
  const { leaveDialog } = useUnsavedGuard(dirty);

  const startEdit = (artist: AdminArtistRow) => {
    setNote(null);
    setEditTried(false);
    setEditing(artist);
    setDraft({ name: artist.name, label: artist.label, addLink: '' });
  };

  const save = async () => {
    if (!editing || !organization) return;
    setEditTried(true);
    if (!draft.name.trim() || (draft.addLink.trim() && !validLink(draft.addLink.trim()))) return;
    const changes = {
      ...(draft.name.trim() !== editing.name && { name: draft.name.trim() }),
      ...(draft.label.trim() !== editing.label && { label: draft.label.trim() }),
      ...(draft.addLink.trim() && { addLink: draft.addLink.trim() }),
    };
    if (Object.keys(changes).length === 0) return setNote({ text: COPY.nothingChanged });
    setBusy(true);
    setNote(null);
    try {
      const result = await updateManageArtist(editing.id, editing.updatedAt, changes, organization.id);
      setNote({ text: result.status === 'suggested' ? result.message : COPY.saved(result.festivalsUpdated) });
      setEditing(null);
      await refresh();
    } catch (error) {
      if ((error as { code?: string })?.code === 'ARTIST_CHANGED') {
        const fresh = changedArtistFrom(error);
        if (fresh) {
          // Keep the draft and reopen on the current row, so the typed changes are not lost.
          setNote({ text: COPY.changedByOther, error: true });
          setEditing({ ...editing, ...fresh });
        } else {
          setNote({ text: mapErrorToUserMessage(error, COPY.saveReload), error: true });
          setEditing(null);
        }
        await refresh();
      } else {
        setNote({ text: mapErrorToUserMessage(error, COPY.saveFailed), error: true });
      }
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    if (!organization) return;
    setCreateTried(true);
    if (!newName.trim() || (newLink.trim() && !validLink(newLink.trim()))) return;
    setBusy(true);
    setNote(null);
    try {
      const artist = await createManageArtist(
        { name: newName.trim(), ...(newLabel.trim() && { label: newLabel.trim() }), ...(newLink.trim() && { link: newLink.trim() }) },
        organization.id,
      );
      setNote({ text: COPY.created(artistTitle(artist)) });
      setNewName('');
      setNewLabel('');
      setNewLink('');
      setCreateTried(false);
      await refresh();
    } catch (error) {
      setNote({ text: mapErrorToUserMessage(error, COPY.createFailed), error: true });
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

  // undefined while loading; null when the id is not one of the member's organizations.
  if (organization === undefined && !orgError) {
    return shell(<LoadingState label={COPY.loading} />);
  }
  if (orgError || !organization) {
    return shell(
      <LoadErrorState
        title={orgError ? COPY.searchError.title : COPY.noOrganization.title}
        message={orgError ? mapErrorToUserMessage(orgError, COPY.searchError.fallback) : COPY.noOrganization.message}
        action={orgError ? { label: RETRY_LABEL, onPress: () => void loadOrganization() } : undefined}
      />,
    );
  }

  const suspended = organization.status === 'suspended';
  const canWrite = canEditOrgFestival(organization.role) && !suspended;
  const nameError = (tried: boolean, value: string) => (tried && !value.trim() ? COPY.nameError : null);
  const linkError = (tried: boolean, value: string) => (tried && value.trim() && !validLink(value.trim()) ? COPY.linkError : null);
  const visibleSuggestions = showAll ? (suggestions ?? []) : (suggestions ?? []).slice(0, SUGGESTIONS_SHOWN);

  return shell(
    <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
      {!canWrite ? <Text style={styles.meta}>{suspended ? COPY.suspendedNote : COPY.viewerNote}</Text> : null}
      {note ? (
        <Text accessibilityRole={note.error ? 'alert' : undefined} accessibilityLiveRegion="polite" style={note.error ? styles.error : styles.body}>
          {note.text}
        </Text>
      ) : null}

      <Text style={styles.heading} accessibilityRole="header">{COPY.findHeading}</Text>
      <LabeledTextInput label={COPY.searchLabel} value={q} onChangeText={setQ} placeholder={COPY.searchPlaceholder} maxLength={100} autoCapitalize="none" />
      {foundError ? (
        <LoadErrorState
          title={COPY.searchError.title}
          message={mapErrorToUserMessage(foundError, COPY.searchError.fallback)}
          action={{ label: RETRY_LABEL, onPress: () => void search(q.trim()) }}
        />
      ) : found === null ? (
        <Text style={styles.meta}>{COPY.searching}</Text>
      ) : found.length === 0 ? (
        <Text style={styles.meta}>{canWrite ? COPY.noMatchCanCreate : COPY.noMatch}</Text>
      ) : (
        found.map((artist) => (
          <View key={artist.id} style={styles.card}>
            <Text style={styles.cardTitle}>{artist.name}</Text>
            {artist.label ? <Text style={styles.meta}>{artist.label}</Text> : null}
            <Text style={styles.meta}>
              {artist.verified === false ? COPY.unverified : ''}
              {artist.linkCount === 0 ? COPY.noLinks : `${Object.keys(artist.links).map(platformLabel).join(', ')}.`}
            </Text>
            {canWrite && editing?.id !== artist.id ? (
              <AppPressable style={styles.button} accessibilityRole="button" accessibilityLabel={COPY.editA11y(artistTitle(artist))} onPress={() => startEdit(artist)}>
                <Text style={styles.buttonText}>{COPY.edit}</Text>
              </AppPressable>
            ) : null}
            {editing?.id === artist.id ? (
              <View style={styles.form}>
                <LabeledTextInput label={COPY.nameLabel} value={draft.name} onChangeText={(name) => setDraft({ ...draft, name })} maxLength={300} error={nameError(editTried, draft.name)} />
                <LabeledTextInput label={COPY.editLabelField} value={draft.label} onChangeText={(label) => setDraft({ ...draft, label })} maxLength={200} />
                <LabeledTextInput
                  label={COPY.addLink}
                  value={draft.addLink}
                  onChangeText={(addLink) => setDraft({ ...draft, addLink })}
                  maxLength={500}
                  keyboardType="url"
                  autoCapitalize="none"
                  placeholder={COPY.linkPlaceholder}
                  error={linkError(editTried, draft.addLink)}
                />
                <Text style={styles.meta}>{COPY.reviewNote}</Text>
                <View style={styles.actions}>
                  <AppPressable style={[styles.button, busy ? styles.disabled : null]} disabled={busy} accessibilityRole="button" accessibilityState={{ busy, disabled: busy }} onPress={() => void save()}>
                    <Text style={styles.buttonText}>{busy ? COPY.saving : COPY.save}</Text>
                  </AppPressable>
                  <AppPressable style={styles.button} accessibilityRole="button" onPress={() => setEditing(null)}>
                    <Text style={styles.buttonText}>{COPY.cancel}</Text>
                  </AppPressable>
                </View>
              </View>
            ) : null}
          </View>
        ))
      )}
      {found?.length === SEARCH_LIMIT ? <Text style={styles.meta}>{COPY.limit(SEARCH_LIMIT)}</Text> : null}

      <Text style={styles.heading} accessibilityRole="header">{COPY.createHeading}</Text>
      <LabeledTextInput label={COPY.nameLabel} value={newName} onChangeText={setNewName} maxLength={300} editable={canWrite} error={nameError(createTried, newName)} />
      <LabeledTextInput label={COPY.createLabelField} value={newLabel} onChangeText={setNewLabel} maxLength={200} editable={canWrite} />
      <LabeledTextInput
        label={COPY.createLink}
        value={newLink}
        onChangeText={setNewLink}
        maxLength={500}
        keyboardType="url"
        autoCapitalize="none"
        placeholder={COPY.linkPlaceholder}
        editable={canWrite}
        error={linkError(createTried, newLink)}
      />
      <AppPressable
        style={[styles.button, !canWrite || busy || !newName.trim() ? styles.disabled : null]}
        disabled={!canWrite || busy || !newName.trim()}
        accessibilityRole="button"
        accessibilityState={{ busy, disabled: !canWrite || busy || !newName.trim() }}
        onPress={() => void create()}
      >
        <Text style={styles.buttonText}>{busy ? COPY.creating : COPY.create}</Text>
      </AppPressable>

      <Text style={styles.heading} accessibilityRole="header">{COPY.suggestionsHeading}</Text>
      {suggestionsError ? (
        <LoadErrorState
          title={COPY.suggestionsError.title}
          message={mapErrorToUserMessage(suggestionsError, COPY.suggestionsError.fallback)}
          action={{ label: RETRY_LABEL, onPress: () => void loadSuggestions() }}
        />
      ) : suggestions === null ? (
        <Text style={styles.meta}>{COPY.suggestionsLoading}</Text>
      ) : suggestions.length === 0 ? (
        <Text style={styles.meta}>{COPY.suggestionsEmpty}</Text>
      ) : (
        visibleSuggestions.map((s) => (
          <View key={s.id} style={styles.card}>
            <Text style={styles.cardTitle}>
              {s.artistName} · {COPY.status[s.status]}
              {day(s.createdAt) ? COPY.sent(day(s.createdAt)) : ''}
            </Text>
            <Text style={styles.meta}>{describeSuggestedChanges(s.changes).join('. ')}.</Text>
            {s.note ? <Text style={styles.meta}>{COPY.festieSays(s.note)}</Text> : null}
          </View>
        ))
      )}
      {!showAll && (suggestions?.length ?? 0) > SUGGESTIONS_SHOWN ? (
        <AppPressable style={styles.button} accessibilityRole="button" onPress={() => setShowAll(true)}>
          <Text style={styles.buttonText}>{COPY.showMore((suggestions?.length ?? 0) - SUGGESTIONS_SHOWN)}</Text>
        </AppPressable>
      ) : null}
      {leaveDialog}
    </ScrollView>,
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.colors.bg.primary },
  scroll: { width: '100%', maxWidth: 600, alignSelf: 'center', padding: t.spacing[4], gap: t.spacing[3] },
  heading: { ...typeStyle('body', 600), color: t.colors.text.primary, marginTop: t.spacing[2] },
  card: { borderWidth: 1, borderColor: t.colors.border.default, borderRadius: 12, padding: t.spacing[4], gap: t.spacing[2] },
  cardTitle: { ...typeStyle('body', 600), color: t.colors.text.primary },
  meta: { ...typeStyle('caption'), color: t.colors.text.muted },
  body: { ...typeStyle('body'), color: t.colors.text.primary },
  error: { ...typeStyle('caption', 600), color: t.colors.text.danger },
  form: { gap: t.spacing[3] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[2] },
  button: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: t.spacing[4],
    justifyContent: 'center',
    alignSelf: 'flex-start',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  buttonText: { ...typeStyle('body', 600), color: t.colors.text.primary },
  disabled: { opacity: 0.5 },
}));
