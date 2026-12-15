import { useRef } from 'react';
import { Pressable, TextInput, type TextInputInstance } from 'react-native';
import AppPressable from '../AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useTokens } from '../../hooks/useTokens';
import { useStyles } from './styles';

interface PicksSearchFieldProps {
  search: string;
  setSearch: (q: string) => void;
  planList?: 'reminders' | 'notes' | null;
}

export default function PicksSearchField({
  search,
  setSearch,
  planList,
}: PicksSearchFieldProps) {
  const styles = useStyles();
  const t = useTokens();
  const inputRef = useRef<TextInputInstance>(null);
  return (
// The padded row focuses the field too, so the whole 44pt strip is the target, not only the text line.
<Pressable style={styles.searchRow} accessible={false} onPress={() => inputRef.current?.focus()}>
  <Ionicons name="search" size={t.iconSize.sm} color={t.colors.text.placeholder} />
  {/* Raw TextInput on purpose: the whole 44pt searchRow is the focus target and owns the border, so TextField's own row would double it. */}
  <TextInput
    ref={inputRef}
    style={styles.searchInput}
    value={search}
    onChangeText={setSearch}
    placeholder="Search artist or stage"
    placeholderTextColor={t.colors.text.placeholder}
    autoCapitalize="none"
    autoCorrect={false}
    autoFocus={search.length === 0}
    returnKeyType="search"
    accessibilityLabel={planList === 'reminders' ? 'Search reminders' : planList === 'notes' ? 'Search notes' : 'Filter my picks'}
  />
  {search.length > 0 ? (
    <AppPressable
      style={styles.clearSearchButton}
      onPress={() => setSearch('')}
      accessibilityRole="button"
      accessibilityLabel="Clear search"
    >
      <Ionicons name="close-circle" size={t.iconSize.action} color={t.colors.text.muted} />
    </AppPressable>
  ) : null}
</Pressable>
  );
}
