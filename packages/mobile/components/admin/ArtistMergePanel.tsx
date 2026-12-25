import { useEffect, useMemo, useState } from 'react';
import { View, Text } from 'react-native';
import {
  ARTIST_CHANGED,
  artistTitle,
  buildMergePick,
  differingMergeFields,
  getArtistUse,
  mergeArtists,
  mergeFestivalCount,
  mapErrorToUserMessage,
  mergePreviewText,
  searchArtists,
  withReauth,
} from '@festie/shared/services';
import { ApiClientError } from '@festie/shared/services/api';
import type { AdminArtistRow, ArtistUse, MergeField, MergeSelection } from '@festie/shared/services';
import { makeStyles, typeStyle } from '../../hooks/useTokens';
import AppPressable from '../AppPressable';
import TextField from '../TextField';
import ConfirmDialog from './ConfirmDialog';
import { useReauthPrompt } from './ReauthDialog';

export interface ArtistMergePanelProps {
  /** The artist whose row is open. The editor picks the other artist and which of the two survives. */
  artist: AdminArtistRow;
  /** The artists the list says this one may duplicate. They come first, whatever the search finds. */
  suggested?: AdminArtistRow[];
  /** Called after a merge with the id of the artist that is gone: the list behind this panel reloads. */
  onMerged: (goneId: string) => void;
  /** Called when the server says an artist changed: the list reloads and the pair starts again. */
  onStale?: () => void;
  onClose: () => void;
}

const SEARCH_DELAY_MS = 300;
const appearances = (use: ArtistUse) => use.counts.sets + use.counts.lineupEntries;

/**
 * Merge two artists (same flow as the web Artists tab). Pick the other artist, which one survives (default: the
 * one with more appearances) and, per differing field, which value stays. A merge cannot be undone, so it
 * asks to confirm and then for a recent password check.
 */
export default function ArtistMergePanel({ artist, suggested = [], onMerged, onStale, onClose }: ArtistMergePanelProps) {
  const styles = useStyles();
  const { ask, reauthDialog } = useReauthPrompt();
  const [query, setQuery] = useState(artist.name);
  const [found, setFound] = useState<AdminArtistRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [other, setOther] = useState<AdminArtistRow | null>(null);
  const [uses, setUses] = useState<{ this: ArtistUse; other: ArtistUse } | null>(null);
  const [survivor, setSurvivor] = useState<MergeSelection>('this');
  const [choice, setChoice] = useState<Partial<Record<MergeField, MergeSelection>>>({});
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (other) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const rows = await searchArtists(query.trim());
        if (!cancelled) setFound(rows.filter((row) => row.id !== artist.id));
      } catch {
        if (!cancelled) setError("Couldn't search the artists. Try again.");
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, other, artist.id]);

  const choose = async (row: AdminArtistRow) => {
    setError(null);
    setBusy(true);
    try {
      const [mine, theirs] = await Promise.all([getArtistUse(artist.id), getArtistUse(row.id)]);
      setUses({ this: mine, other: theirs });
      setSurvivor(appearances(theirs) > appearances(mine) ? 'other' : 'this');
      setChoice({});
      setOther(row);
    } catch {
      setError("Couldn't load where these artists play. Try again.");
    } finally {
      setBusy(false);
    }
  };

  // The list's suggested partners lead: a name search cannot find a partner whose name differs by one letter.
  const candidates = [...suggested, ...found.filter((row) => !suggested.some((s) => s.id === row.id))];
  const options = useMemo(() => (other ? differingMergeFields(artist, other) : []), [artist, other]);
  const winner = other && (survivor === 'this' ? artist : other);
  const loser = other && (survivor === 'this' ? other : artist);
  const loserUse = uses && (survivor === 'this' ? uses.other : uses.this);
  const preview = winner && loser && loserUse ? mergePreviewText(loser, winner, loserUse) : '';

  const merge = async () => {
    setConfirming(false);
    if (!other || !uses || !winner || !loser) return;
    const pick = buildMergePick(choice, survivor);
    const acceptedFestivals = mergeFestivalCount(uses.this, uses.other);
    setError(null);
    setBusy(true);
    try {
      const done = await withReauth(() => mergeArtists(winner, loser, { pick, acceptedFestivals }), ask, {
        retryWrongPassword: true,
      });
      if (done === null) return;
      onMerged(loser.id);
      onClose();
    } catch (err) {
      setError(mapErrorToUserMessage(err, "Couldn't merge these artists. Try again."));
      if (err instanceof ApiClientError && err.code === ARTIST_CHANGED) {
        // The tokens and counts are stale: reload the list and start the pair again.
        setOther(null);
        setUses(null);
        onStale?.();
      }
    } finally {
      setBusy(false);
    }
  };

  const radio = (label: string, selected: boolean, onPress: () => void, a11y: string) => (
    <AppPressable
      key={a11y}
      onPress={onPress}
      style={styles.radioRow}
      activeOpacity={0.7}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={a11y}
    >
      <View style={[styles.radio, selected ? styles.radioOn : null]} />
      <Text style={styles.radioText}>{label}</Text>
    </AppPressable>
  );

  return (
    <View style={styles.panel}>
      <View style={styles.headRow}>
        <Text style={styles.title}>{`Merge ${artistTitle(artist)} with…`}</Text>
        <AppPressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Cancel merge" style={styles.textBtn}>
          <Text style={styles.linkText}>Cancel</Text>
        </AppPressable>
      </View>

      {!other ? (
        <>
          <TextField
            value={query}
            onChangeText={setQuery}
            placeholder="Search by name"
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Search for the other artist"
          />
          {searching ? <Text style={styles.hint}>Searching…</Text> : null}
          {!searching && candidates.length === 0 ? <Text style={styles.hint}>No other artist matches.</Text> : null}
          {candidates.length > 20 ? <Text style={styles.hint}>{`Showing 20 of ${candidates.length}. Type more of the name.`}</Text> : null}
          {candidates.slice(0, 20).map((row) => (
            <AppPressable
              key={row.id}
              onPress={() => void choose(row)}
              disabled={busy}
              style={[styles.pickBtn, busy ? styles.btnDisabled : null]}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Merge with ${artistTitle(row)}`}
            >
              <Text style={styles.pickText}>{artistTitle(row)}</Text>
            </AppPressable>
          ))}
        </>
      ) : null}

      {other && uses && winner && loser && loserUse ? (
        <>
          <Text style={styles.legend}>Which artist stays?</Text>
          <View accessibilityRole="radiogroup">
            {(['this', 'other'] as const).map((side) => {
              const row = side === 'this' ? artist : other;
              return radio(
                `${artistTitle(row)} (${appearances(uses[side])} appearances)`,
                survivor === side,
                () => setSurvivor(side),
                `Keep ${artistTitle(row)}`,
              );
            })}
          </View>
          {options.map((option) => (
            <View key={option.field} style={styles.group} accessibilityRole="radiogroup">
              <Text style={styles.legend}>{option.label}</Text>
              {(['this', 'other'] as const).map((side) =>
                radio(
                  option[side],
                  (choice[option.field] ?? survivor) === side,
                  () => setChoice((c) => ({ ...c, [option.field]: side })),
                  `${option.label}: ${option[side]}`,
                ),
              )}
            </View>
          ))}
          <Text style={styles.preview}>{preview}</Text>
          <View style={styles.headRow}>
            <AppPressable
              onPress={() => setConfirming(true)}
              disabled={busy}
              style={[styles.dangerBtn, busy ? styles.dangerBtnDisabled : null]}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Merge"
              accessibilityState={{ busy, disabled: busy }}
            >
              <Text style={[styles.dangerBtnText, busy ? styles.dangerBtnTextDisabled : null]}>{busy ? 'Merging…' : 'Merge'}</Text>
            </AppPressable>
            <AppPressable
              onPress={() => {
                setOther(null);
                setUses(null);
              }}
              disabled={busy}
              style={styles.textBtn}
              accessibilityRole="button"
              accessibilityLabel="Pick another artist"
            >
              <Text style={styles.linkText}>Pick another artist</Text>
            </AppPressable>
          </View>
        </>
      ) : null}

      {error ? (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}

      <ConfirmDialog
        visible={confirming}
        title={loser && winner ? `Merge ${artistTitle(loser)} into ${artistTitle(winner)}?` : 'Merge?'}
        message={`${preview} You will be asked for your password.`}
        confirmLabel="Merge"
        destructive
        onCancel={() => setConfirming(false)}
        onConfirm={() => void merge()}
      />
      {reauthDialog}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  panel: {
    borderWidth: 1,
    borderColor: t.colors.border.default,
    borderRadius: t.radii.default,
    padding: t.spacing[3],
    gap: t.spacing[2],
  },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing[2] },
  title: { ...typeStyle('body', 600), color: t.colors.text.primary, flex: 1 },
  group: { gap: t.spacing[1] },
  legend: { ...typeStyle('caption'), color: t.colors.text.muted },
  hint: { ...typeStyle('caption'), color: t.colors.text.muted },
  preview: { ...typeStyle('caption'), color: t.colors.text.secondary },
  error: { ...typeStyle('caption'), color: t.colors.text.danger },
  pickBtn: {
    minHeight: 44,
    paddingHorizontal: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
    justifyContent: 'center',
  },
  pickText: { ...typeStyle('caption', 600), color: t.colors.accent.aqua },
  radioRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: t.spacing[2] },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: t.colors.border.default },
  radioOn: { borderColor: t.colors.accent.aqua, backgroundColor: t.colors.accent.aqua },
  radioText: { ...typeStyle('caption'), color: t.colors.text.primary, flex: 1 },
  textBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: t.spacing[2] },
  linkText: { ...typeStyle('caption', 600), color: t.colors.accent.aqua },
  dangerBtn: {
    minHeight: 44,
    paddingHorizontal: t.spacing[4],
    borderRadius: t.radii.default,
    backgroundColor: t.colors.accent.coralStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerBtnText: { ...typeStyle('caption', 600), color: t.colors.text.onAccent },
  dangerBtnDisabled: { backgroundColor: t.colors.bg.disabled },
  dangerBtnTextDisabled: { color: t.colors.text.disabled },
  btnDisabled: { opacity: 0.5 },
}));
