import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Image, Linking } from 'react-native';
import {
  artistTitle,
  changeEverywhereText,
  findSpotifyCandidates,
  followersText,
  mapErrorToUserMessage,
  pickSpotifyCandidates,
} from '@festie/shared/services';
import type { SpotifyCandidate, SpotifyCandidateRow, SpotifyPick, SpotifyPickResult } from '@festie/shared/services';
import { isSafeExternalUrl } from '@festie/shared/utils';
import { makeStyles, typeStyle } from '../../hooks/useTokens';
import AppPressable from '../AppPressable';
import ConfirmDialog from './ConfirmDialog';

export interface SpotifyCandidatesPanelProps {
  festivalId: string;
  /** Called after picks were stored, so the artist list behind this panel reloads. */
  onApplied: () => void;
  onClose: () => void;
}

interface PickRequest {
  row: SpotifyCandidateRow;
  spotifyId: string;
  /** Other festivals the editor confirmed; 0 when none was shown. */
  acceptedAlsoOn: number;
}

interface Confirm {
  text: string;
  label: string;
  run: () => void;
}

/**
 * Admin: "Find Spotify links" (same flow as the web Artists tab). Shows the top 3 Spotify candidates for each
 * artist on the festival that has no Spotify link. The editor selects one per artist or "None of these", then
 * applies the selection. Nothing is stored until then: Festie never links an artist from a guess. A selection on
 * an artist that plays at other festivals asks first, because it changes them too, past ones included.
 */
export default function SpotifyCandidatesPanel({ festivalId, onApplied, onClose }: SpotifyCandidatesPanelProps) {
  const styles = useStyles();
  const [rows, setRows] = useState<SpotifyCandidateRow[] | null>(null);
  const [notSearched, setNotSearched] = useState(0);
  const [searchFailed, setSearchFailed] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [applyError, setApplyError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const started = useRef(false);
  // Artists the next search leaves out: skipped by the editor, or unmatched by Spotify. Without it they hold the first slots of every run.
  const skip = useRef(new Set<string>());

  const search = useCallback(async () => {
    setFailed(null);
    setRows(null);
    setSelected({});
    try {
      const found = await findSpotifyCandidates(festivalId, [...skip.current]);
      // When Spotify answered for everyone, an artist with no candidates has no match. Otherwise it may be a failed search: keep it.
      if (found.searchFailed === 0) for (const r of found.artists) if (r.candidates.length === 0) skip.current.add(r.artist.id);
      setRows(found.artists);
      setNotSearched(found.notSearched);
      setSearchFailed(found.searchFailed);
    } catch (err) {
      setFailed(mapErrorToUserMessage(err, "Couldn't search Spotify. Try again."));
    }
  }, [festivalId]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void search();
  }, [search]);

  const shownRows = (rows ?? []).filter((row) => !dismissed.has(row.artist.id));
  const requests = shownRows.flatMap((row): PickRequest[] =>
    selected[row.artist.id] ? [{ row, spotifyId: selected[row.artist.id]!, acceptedAlsoOn: row.artist.alsoOn }] : [],
  );

  const setMessage = (artistId: string, text: string | null) =>
    setMessages((m) => {
      const { [artistId]: _gone, ...rest } = m;
      return text ? { ...rest, [artistId]: text } : rest;
    });

  /** Sends picks and reads each answer. A `shared` answer asks the editor, then sends that pick again with the count it showed. */
  const apply = async (toSend: PickRequest[]) => {
    setBusy(true);
    setApplyError(null);
    for (const request of toSend) setMessage(request.row.artist.id, null);
    try {
      const picks: SpotifyPick[] = toSend.map(({ row, spotifyId, acceptedAlsoOn }) => ({
        artistId: row.artist.id,
        expectedUpdatedAt: row.artist.updatedAt,
        spotifyId,
        ...(acceptedAlsoOn > 0 ? { acceptedAlsoOn } : {}),
      }));
      const results = await pickSpotifyCandidates(festivalId, picks);
      const byArtist = new Map<string, SpotifyPickResult>(results.map((r) => [r.artistId, r]));
      const saved = new Set<string>();
      const askAgain: PickRequest[] = [];
      for (const request of toSend) {
        const id = request.row.artist.id;
        const result = byArtist.get(id);
        if (!result) continue;
        if (result.status === 'saved') saved.add(id);
        else if (result.status === 'shared') askAgain.push({ ...request, acceptedAlsoOn: result.alsoOn ?? 0 });
        else {
          setMessage(id, result.message ?? "Couldn't save this pick. Try again.");
          const current = result.artist;
          if (result.status === 'changed' && current?.links?.spotify) {
            // Someone else linked it: a pick can never replace a link, so the row is done.
            saved.add(id);
          } else if (result.status === 'changed' && current) {
            setRows((list) => (list ?? []).map((r) => (r.artist.id === id ? { ...r, artist: { ...r.artist, ...current } } : r)));
          }
        }
      }
      if (saved.size > 0) {
        setRows((list) => (list ?? []).filter((r) => !saved.has(r.artist.id)));
        setSelected((s) => Object.fromEntries(Object.entries(s).filter(([id]) => !saved.has(id))));
        onApplied();
      }
      if (askAgain.length > 0) {
        const first = askAgain[0]!;
        setConfirm({
          text:
            askAgain.length === 1
              ? changeEverywhereText(first.row.artist.name, first.acceptedAlsoOn)
              : `${askAgain.length} of these artists are also on other festivals, including past ones. Link them everywhere?`,
          label: 'Change everywhere',
          run: () => void apply(askAgain),
        });
      }
    } catch (err) {
      setApplyError(mapErrorToUserMessage(err, "Couldn't save the picks. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const applySelected = () => {
    const shared = requests.filter((r) => r.acceptedAlsoOn > 0).length;
    setConfirm({
      text:
        shared > 0
          ? `Link ${requests.length} ${requests.length === 1 ? 'artist' : 'artists'} to Spotify? ${shared} of them ${shared === 1 ? 'is' : 'are'} also on other festivals, including past ones, so this changes them too.`
          : `Link ${requests.length} ${requests.length === 1 ? 'artist' : 'artists'} to Spotify?`,
      label: 'Link artists',
      run: () => void apply(requests),
    });
  };

  const select = (row: SpotifyCandidateRow, candidate: SpotifyCandidate) =>
    setSelected((s) => {
      const { [row.artist.id]: current, ...rest } = s;
      return current === candidate.spotifyId ? rest : { ...rest, [row.artist.id]: candidate.spotifyId };
    });

  return (
    <View style={styles.panel}>
      <View style={styles.headRow}>
        <Text style={styles.title} accessibilityRole="header">Find Spotify links</Text>
        <AppPressable onPress={onClose} style={styles.btn} accessibilityRole="button" accessibilityLabel="Close Find Spotify links">
          <Text style={styles.btnText}>Done</Text>
        </AppPressable>
      </View>

      {rows === null && failed === null ? <Text style={styles.hint}>Searching Spotify…</Text> : null}
      {failed !== null ? (
        <View accessibilityRole="alert" style={styles.stack}>
          <Text style={styles.error}>{failed}</Text>
          <AppPressable onPress={() => void search()} style={styles.btn} accessibilityRole="button" accessibilityLabel="Try searching Spotify again">
            <Text style={styles.btnText}>Try again</Text>
          </AppPressable>
        </View>
      ) : null}

      {rows !== null ? (
        <>
          <Text style={styles.body}>
            {shownRows.length === 0
              ? 'Every artist on this festival has a Spotify link, or you skipped the rest.'
              : `${shownRows.length} ${shownRows.length === 1 ? 'artist has' : 'artists have'} no Spotify link. Select the right Spotify artist for each, or choose None of these.`}
          </Text>
          {searchFailed > 0 ? (
            <Text accessibilityRole="alert" style={styles.error}>
              Spotify did not answer for {searchFailed} {searchFailed === 1 ? 'artist' : 'artists'}. Search again to try them.
            </Text>
          ) : null}
          {notSearched > 0 ? (
            <Text style={styles.hint}>
              {notSearched} more {notSearched === 1 ? 'artist was' : 'artists were'} not searched. Link or skip these, then search again.
            </Text>
          ) : null}
          {applyError ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {applyError}
            </Text>
          ) : null}
          <View style={styles.toolbar}>
            <AppPressable
              onPress={applySelected}
              disabled={busy || requests.length === 0}
              style={[styles.btn, busy || requests.length === 0 ? styles.disabled : null]}
              accessibilityRole="button"
              accessibilityLabel={`Apply selected, ${requests.length}`}
              accessibilityState={{ busy, disabled: busy || requests.length === 0 }}
            >
              <Text style={styles.btnText}>{busy ? 'Saving…' : `Apply selected (${requests.length})`}</Text>
            </AppPressable>
            <AppPressable
              onPress={() => void search()}
              disabled={busy}
              style={[styles.btn, busy ? styles.disabled : null]}
              accessibilityRole="button"
              accessibilityLabel="Search Spotify again"
            >
              <Text style={styles.btnText}>Search again</Text>
            </AppPressable>
          </View>

          {shownRows.map((row) => (
            <View key={row.artist.id} style={styles.row}>
              <Text style={styles.name}>
                {artistTitle(row.artist)}
                {row.artist.alsoOn > 0 ? `  ·  Also on ${row.artist.alsoOn} ${row.artist.alsoOn === 1 ? 'festival' : 'festivals'}` : ''}
              </Text>
              {row.candidates.length === 0 ? <Text style={styles.hint}>Spotify has no artist with this name.</Text> : null}
              {row.candidates.map((candidate) => {
                const on = selected[row.artist.id] === candidate.spotifyId;
                const detail = [followersText(candidate.followers), candidate.genres.slice(0, 3).join(', ')].filter(Boolean).join(' · ');
                const blocked = candidate.linkedTo !== null;
                return (
                  <View key={candidate.spotifyId} style={styles.candidate}>
                    <AppPressable
                      onPress={() => select(row, candidate)}
                      disabled={busy || blocked}
                      style={[styles.candidateMain, on ? styles.candidateOn : null, busy || blocked ? styles.disabled : null]}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on, disabled: busy || blocked }}
                      accessibilityLabel={`Select ${candidate.name} for ${artistTitle(row.artist)}`}
                    >
                      <View style={styles.candidateBody}>
                        {/* The name carries the meaning, so the picture is decoration for the screen reader (as alt="" on web). */}
                        <View accessible={false} style={styles.avatar}>
                          {candidate.imageUrl && isSafeExternalUrl(candidate.imageUrl) ? (
                            <Image source={{ uri: candidate.imageUrl }} style={styles.avatarImage} accessible={false} accessibilityIgnoresInvertColors />
                          ) : null}
                        </View>
                        <View style={styles.candidateText}>
                          <Text style={styles.name}>
                            {candidate.name}
                            {candidate.exact ? '  ·  Exact name' : ''}
                          </Text>
                          {detail ? <Text style={styles.hint}>{detail}</Text> : null}
                          {blocked ? <Text style={styles.error}>Already linked to {candidate.linkedTo}. Possible duplicate.</Text> : null}
                        </View>
                      </View>
                    </AppPressable>
                    {isSafeExternalUrl(candidate.spotifyUrl) ? (
                      <AppPressable
                        onPress={() => void Linking.openURL(candidate.spotifyUrl)}
                        style={styles.btn}
                        accessibilityRole="link"
                        accessibilityLabel={`Preview ${candidate.name} on Spotify`}
                      >
                        <Text style={styles.btnText}>Preview</Text>
                      </AppPressable>
                    ) : null}
                  </View>
                );
              })}
              <AppPressable
                onPress={() => {
                  skip.current.add(row.artist.id);
                  setDismissed((d) => new Set(d).add(row.artist.id));
                  setSelected((s) => {
                    const { [row.artist.id]: _gone, ...rest } = s;
                    return rest;
                  });
                }}
                disabled={busy}
                style={[styles.btn, busy ? styles.disabled : null]}
                accessibilityRole="button"
                accessibilityLabel={`None of these for ${artistTitle(row.artist)}`}
              >
                <Text style={styles.btnText}>None of these</Text>
              </AppPressable>
              {messages[row.artist.id] ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {messages[row.artist.id]}
                </Text>
              ) : null}
            </View>
          ))}
        </>
      ) : null}

      <ConfirmDialog
        visible={confirm !== null}
        title="Change everywhere?"
        message={confirm?.text ?? ''}
        confirmLabel={confirm?.label ?? 'Link artists'}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const run = confirm?.run;
          setConfirm(null);
          run?.();
        }}
      />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  panel: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    padding: t.spacing[4],
    gap: t.spacing[3],
  },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing[2] },
  stack: { gap: t.spacing[2] },
  title: { ...typeStyle('body', 600), color: t.colors.text.primary },
  body: { ...typeStyle('caption'), color: t.colors.text.secondary },
  hint: { ...typeStyle('caption'), color: t.colors.text.muted },
  error: { ...typeStyle('caption', 600), color: t.colors.text.danger },
  name: { ...typeStyle('body', 600), color: t.colors.text.primary },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[2] },
  row: { gap: t.spacing[2], borderTopWidth: 1, borderTopColor: t.colors.border.default, paddingTop: t.spacing[3] },
  candidate: { flexDirection: 'row', alignItems: 'center', gap: t.spacing[2] },
  candidateMain: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
    padding: t.spacing[2],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  candidateBody: { flexDirection: 'row', alignItems: 'center', gap: t.spacing[2] },
  candidateText: { flex: 1, gap: t.spacing[1] },
  avatar: { width: 44, height: 44, borderRadius: 22, overflow: 'hidden', backgroundColor: t.colors.bg.card },
  avatarImage: { width: 44, height: 44 },
  candidateOn: { borderColor: t.colors.accent.aqua },
  btn: {
    minHeight: 44,
    paddingHorizontal: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: { ...typeStyle('caption', 600), color: t.colors.accent.aqua },
  disabled: { opacity: 0.5 },
}));
