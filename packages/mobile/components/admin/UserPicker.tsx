import { useEffect, useRef, useState } from 'react';
import { View, Text, FlatList, useWindowDimensions } from 'react-native';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { fetchAdminUsers, mapErrorToUserMessage, type AdminUserRow } from '@festie/shared/services';
import { maskEmail } from '@festie/shared/utils';
import AppPressable from '../AppPressable';
import Avatar from '../Avatar';
import Button from '../Button';
import SheetShell from '../SheetShell';
import { Skeleton, SkeletonGroup } from '../Skeleton';
import { SearchField } from './AdminFields';
import DialogTitle from './DialogTitle';
import { makeStyles, typeStyle } from '../../hooks/useTokens';

/**
 * Admin user picker: search every user, tap Add. Mirrors the web
 * UserPickerDialog. The parent closes it after a successful pick; a failed
 * pick shows its message here.
 */
export interface UserPickerProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  existingUserIds?: string[];
  /** Why nobody can be added now. Every Add is off. */
  fullMessage?: string | null;
  onPick: (user: AdminUserRow) => Promise<void>;
}

const SEARCH_DEBOUNCE_MS = 300;
const PAGE_SIZE = 10;
const SKELETON_ROWS = [0, 1, 2, 3, 4];

export default function UserPicker({
  visible,
  onClose,
  title,
  existingUserIds = [],
  fullMessage,
  onPick,
}: UserPickerProps) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AdminUserRow[]>([]);
  // null until the first answer.
  const [searched, setSearched] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchFailed, setSearchFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [pickingId, setPickingId] = useState<string | null>(null);
  const requestId = useRef(0);

  // A good pick closes the sheet from outside, so each opening clears what the last one left.
  useEffect(() => {
    if (!visible) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- each opening starts empty.
    setQuery('');
    setResults([]);
    setTotal(0);
    setSearched(null);
    setError(null);
    setSearchFailed(false);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const id = ++requestId.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tied to the fetch lifecycle: the search starts when the query changes.
    setSearching(true);
    const timer = setTimeout(() => {
      fetchAdminUsers({ search: query.trim(), limit: PAGE_SIZE })
        .then(({ users, total: all }) => {
          if (id !== requestId.current) return;
          setResults(users);
          setTotal(all);
          setSearched(query.trim());
          setError(null);
          setSearchFailed(false);
        })
        .catch((err: unknown) => {
          if (id !== requestId.current) return;
          setError(mapErrorToUserMessage(err, "Couldn't search users. Try again."));
          setSearchFailed(true);
        })
        .finally(() => {
          if (id === requestId.current) setSearching(false);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [visible, query, attempt]);

  const handleClose = () => {
    if (pickingId) return;
    onClose();
  };

  const pick = async (user: AdminUserRow) => {
    setPickingId(user.id);
    setError(null);
    setSearchFailed(false);
    try {
      await onPick(user);
    } catch (err: unknown) {
      setError(mapErrorToUserMessage(err, "Couldn't add that user. Try again."));
    } finally {
      setPickingId(null);
    }
  };

  const firstLoad = searching && searched === null && !error;
  return (
    <SheetShell visible={visible} onClose={handleClose} backdropLabel="Close" keyboardAvoiding>
      <DialogTitle text={title} />
      <SearchField label="Search users" placeholder="Username or email" value={query} onChangeText={setQuery} />
      {fullMessage ? <Text style={styles.hint}>{fullMessage}</Text> : null}
      {searching ? (
        <Text style={styles.hint} accessibilityLiveRegion="polite">
          Searching…
        </Text>
      ) : null}
      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
            {error}
          </Text>
          {searchFailed ? (
            <Button label={RETRY_LABEL} variant="quiet" loading={searching} onPress={() => setAttempt((n) => n + 1)} style={styles.start} />
          ) : null}
        </View>
      ) : null}
      {firstLoad ? (
        <SkeletonGroup>
          {SKELETON_ROWS.map((i) => (
            <View key={i} style={[styles.row, i > 0 && styles.rowLine]}>
              <Skeleton width={40} height={40} radius={20} />
              <Skeleton width="50%" />
            </View>
          ))}
        </SkeletonGroup>
      ) : null}
      <FlatList
        data={results}
        keyExtractor={(u) => u.id}
        keyboardShouldPersistTaps="handled"
        style={styles.list}
        ListEmptyComponent={
          searched !== null && !searching && !searchFailed ? (
            <View style={styles.errorBox}>
              <Text style={styles.hint}>{searched ? `No one called "${searched}"` : 'No users yet'}</Text>
              {searched ? <Button label="Clear search" variant="quiet" onPress={() => setQuery('')} style={styles.start} /> : null}
            </View>
          ) : undefined
        }
        ListFooterComponent={total > PAGE_SIZE ? <Text style={styles.footer}>{`Showing ${PAGE_SIZE} of ${total}. Type more to narrow.`}</Text> : undefined}
        renderItem={({ item: user, index }) => {
          const isMember = existingUserIds.includes(user.id);
          const adding = pickingId === user.id;
          const addBlocked = !!fullMessage || !!pickingId;
          return (
            <View style={[styles.row, index > 0 && styles.rowLine]}>
              <Avatar name={user.username} image={user.avatarUrl} size="md" decorative />
              {/* Add goes under the words when they would get less than 130 at the normal text size. */}
              <View style={styles.words}>
                <View style={[styles.meta, { flexBasis: 130 * fontScale }]}>
                  <Text style={styles.name}>@{user.username}</Text>
                  <Text style={styles.hint}>{maskEmail(user.email)}</Text>
                </View>
                {isMember ? (
                  <Text style={styles.hint}>In this crew</Text>
                ) : (
                  <AppPressable
                    style={[styles.addButton, addBlocked && styles.addDisabled]}
                    disabled={addBlocked}
                    onPress={() => void pick(user)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`Add ${user.username}`}
                    accessibilityState={{ disabled: addBlocked, busy: adding }}
                  >
                    <Text style={[styles.addLabel, addBlocked && styles.addDisabledLabel]}>{adding ? 'Adding…' : 'Add'}</Text>
                  </AppPressable>
                )}
              </View>
            </View>
          );
        }}
      />
    </SheetShell>
  );
}

const useStyles = makeStyles((t) => ({
  list: {
    flexGrow: 0,
    flexShrink: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    minHeight: 56,
    paddingVertical: t.spacing[2],
  },
  rowLine: {
    borderTopWidth: 1,
    borderTopColor: t.colors.border.edge,
  },
  words: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: t.spacing[3],
    rowGap: t.spacing[1],
  },
  meta: {
    flexGrow: 1,
    flexShrink: 1,
  },
  name: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
  },
  hint: {
    ...typeStyle('label', 400),
    color: t.colors.text.secondary,
  },
  footer: {
    ...typeStyle('label', 400),
    color: t.colors.text.secondary,
    paddingTop: t.spacing[2],
  },
  errorBox: {
    gap: t.spacing[2],
  },
  start: {
    alignSelf: 'flex-start',
  },
  error: {
    ...typeStyle('label', 400),
    color: t.colors.text.danger,
  },
  addButton: {
    minHeight: 44,
    minWidth: 64,
    borderRadius: t.radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: t.spacing[4],
    backgroundColor: t.colors.overlay[5],
  },
  addDisabled: {
    backgroundColor: t.colors.bg.disabled,
  },
  addDisabledLabel: {
    color: t.colors.text.disabled,
  },
  addLabel: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
  },
}));
