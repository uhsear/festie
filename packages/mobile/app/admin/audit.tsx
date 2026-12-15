import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  RefreshControl,
  Pressable,
  type ScrollViewInstance,
} from 'react-native';
import { Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import {
  exportAuditCsv,
  fetchAuditPage,
  mapErrorToUserMessage,
  type AuditEntry,
} from '@festie/shared/services';
import { useAuthStore } from '@festie/shared/stores';
import {
  AUDIT_ACTION_FILTERS,
  timeAgoFromIso,
  auditActionLabel,
  describeAuditChanges,
  parseAuditQuery,
  removeAuditQueryToken,
  setAuditQueryAction,
} from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';
import AppPressable from '../../components/AppPressable';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import SectionLabel from '../../components/SectionLabel';
import { useNoticeScroll } from '../../components/admin';
import { FieldError } from '../../components/admin/AdminFields';
import Button from '../../components/Button';

/**
 * Admin Audit Log — filtered, cursor-paginated view of GET /admin/audit.
 *
 * A toggle picks Admin actions (default) or User activity. One search box takes
 * qualifiers (actor:, user:, action:, after:, before:); the parsed tokens show as
 * removable chips and apply on submit. Export CSV shares up to 1,000 matching rows.
 * Pagination uses the cursor the server returns in meta.nextCursor; Prev goes back
 * through a local stack of cursors.
 *
 * Each row is expandable to show the full detail object as formatted JSON.
 * Gated on isAdmin; non-admins see EmptyState and the route is unreachable
 * (AuthGate in the admin segment also gates the whole folder).
 */

type AuditScope = 'admin' | 'user';

const PAGE_SIZE = 25;

const SEARCH_DEBOUNCE_MS = 700;

export default function AdminAuditScreen() {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const isAdmin = useAuthStore((s) => s.isAdmin);

  // Search text: draft is what is typed, applied is what the list was fetched with.
  const [draft, setDraft] = useState('');
  const [applied, setApplied] = useState('');
  const [submitErrors, setSubmitErrors] = useState<string[]>([]);
  const parsed = useMemo(() => parseAuditQuery(applied), [applied]);
  const [exporting, setExporting] = useState(false);

  // Which log to show: admin actions by default, or what users did.
  const [scope, setScope] = useState<AuditScope>('admin');

  // Pagination
  const [currentCursor, setCurrentCursor] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  // cursorStack holds previous cursors for back-navigation. isPrevAvailable mirrors
  // stack.length > 0 as state so it is safe to read during render (refs must not
  // be read during render — react-hooks/refs).
  const cursorStack = useRef<string[]>([]);
  const [isPrevAvailable, setIsPrevAvailable] = useState(false);
  const [pageNumber, setPageNumber] = useState(1);

  // Data
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Expanded row ids
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  // The raw JSON dump is long, so it stays behind its own toggle inside an expanded row.
  const [rawIds, setRawIds] = useState<Set<string>>(new Set());

  // The type chips sit behind one row, so the first entry is not pushed below the fold.
  const [typeOpen, setTypeOpen] = useState(false);
  // Export result notice; a fresh object per notice so it is spoken on iOS as well.
  const [exportNotice, setExportNotice] = useState<{ text: string; error: boolean } | null>(null);
  const listRef = useNoticeScroll<ScrollViewInstance>(exportNotice);

  const fetchAudit = useCallback(async (cursor: string | null, query: string, auditScope: AuditScope) => {
    setError(null);
    try {
      const page = await fetchAuditPage({
        scope: auditScope,
        ...parseAuditQuery(query).filters,
        cursor,
        limit: PAGE_SIZE,
      });
      setEntries(page.entries);
      setTotal(page.total);
      setNextCursor(page.nextCursor);
    } catch (err) {
      setError(mapErrorToUserMessage(err, 'Something went wrong reaching the server.'));
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once guard: non-admins have nothing to fetch, so clear the initial loading flag. Tied to the fetch lifecycle, not derivable from render inputs.
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    // Another page, scope or filter must never show the previous rows under a failed load.
    setEntries([]);
    fetchAudit(currentCursor, applied, scope).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, fetchAudit, applied, currentCursor, scope]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void fetchAudit(currentCursor, applied, scope).finally(() => setRefreshing(false));
  }, [fetchAudit, currentCursor, applied, scope]);

  // Retry shows the spinner; the pull-to-refresh handler would show the empty state under the error.
  const onRetry = useCallback(() => {
    setLoading(true);
    void fetchAudit(currentCursor, applied, scope).finally(() => setLoading(false));
  }, [fetchAudit, currentCursor, applied, scope]);

  const resetPaging = useCallback(() => {
    cursorStack.current = [];
    setIsPrevAvailable(false);
    setCurrentCursor(null);
    setPageNumber(1);
    setExpandedIds(new Set());
    setRawIds(new Set());
  }, []);

  const applySearch = useCallback(() => {
    const errors = parseAuditQuery(draft).errors;
    setSubmitErrors(errors);
    if (errors.length > 0) return;
    resetPaging();
    setApplied(draft.trim());
  }, [draft, resetPaging]);

  // Typing applies on its own after a pause; Apply and the keyboard Search key apply at once.
  useEffect(() => {
    if (draft.trim() === applied || parseAuditQuery(draft).errors.length > 0) return;
    const timer = setTimeout(applySearch, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [draft, applied, applySearch]);

  const applyQuery = useCallback(
    (next: string) => {
      setDraft(next);
      setSubmitErrors([]);
      resetPaging();
      setApplied(next);
    },
    [resetPaging],
  );

  const removeChip = useCallback((raw: string) => applyQuery(removeAuditQueryToken(applied, raw)), [applied, applyQuery]);

  const changeScope = useCallback(
    (next: AuditScope) => {
      resetPaging();
      setScope(next);
    },
    [resetPaging],
  );

  const handleExport = useCallback(async () => {
    if (exporting) return;
    setExporting(true);
    setExportNotice(null);
    try {
      const { csv, capped } = await exportAuditCsv({ scope, ...parsed.filters });
      const file = new File(Paths.cache, `festie-audit-${new Date().toISOString().slice(0, 10)}.csv`);
      file.create({ overwrite: true });
      file.write(csv);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, {
          mimeType: 'text/csv',
          UTI: 'public.comma-separated-values-text',
          dialogTitle: 'Export audit log',
        });
        // The share sheet is its own confirmation; only the 1,000-row cap needs saying.
        if (capped) {
          setExportNotice({
            text: 'Exported the newest 1,000 rows. Narrow the filters to export older rows.',
            error: false,
          });
        }
      } else {
        setExportNotice({ text: 'Sharing unavailable. File sharing is not available on this device.', error: true });
      }
    } catch {
      setExportNotice({ text: "Couldn't export the audit log. Check your connection and try again.", error: true });
    } finally {
      setExporting(false);
    }
  }, [exporting, scope, parsed.filters]);

  // A page change lands on the entries heading: the first new entry would be below the search and chips otherwise.
  const entriesY = useRef(0);
  const scrollToEntries = useCallback(
    () => listRef.current?.scrollTo({ y: entriesY.current, animated: false }),
    [listRef],
  );

  const goNext = useCallback(() => {
    if (!nextCursor) return;
    cursorStack.current = [...cursorStack.current, currentCursor ?? ''];
    setIsPrevAvailable(true);
    setCurrentCursor(nextCursor);
    setPageNumber((n) => n + 1);
    scrollToEntries();
  }, [nextCursor, currentCursor, scrollToEntries]);

  const goPrev = useCallback(() => {
    const stack = cursorStack.current;
    if (stack.length === 0) return;
    const prev = stack[stack.length - 1] ?? null;
    cursorStack.current = stack.slice(0, -1);
    setIsPrevAvailable(stack.length > 1);
    setCurrentCursor(prev === '' ? null : prev);
    setPageNumber((n) => Math.max(1, n - 1));
    scrollToEntries();
  }, [scrollToEntries]);

  const toggleExpand = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const toggleRaw = useCallback((id: string) => {
    setRawIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);

  const hasActiveFilters = parsed.tokens.length > 0;
  const activeTypeLabel = AUDIT_ACTION_FILTERS.find((c) => c.prefix === (parsed.filters.action ?? ''))?.label ?? 'Custom';

  if (!isAdmin) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ headerShown: true, title: 'Audit log' }} />
        <EmptyState
          icon="lock-closed-outline"
          title="Admins only"
          message="This area is restricted to festival administrators."
        />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          headerShown: true,
          title: 'Audit log',
          headerRight: () => (
            <AppPressable
              style={styles.headerButton}
              onPress={handleExport}
              disabled={exporting}
              accessibilityRole="button"
              accessibilityLabel="Export CSV"
              accessibilityHint="Exports the rows that match your filters, up to 1,000"
            >
              <Text style={[styles.headerButtonText, exporting && styles.filterApplyBtnDisabled]}>
                {exporting ? 'Exporting…' : 'Export'}
              </Text>
            </AppPressable>
          ),
        }}
      />

      {total !== null ? (
        <Text style={styles.headerSubtitle} numberOfLines={1}>
          {total.toLocaleString()} entries{hasActiveFilters ? ' (filtered)' : ''}
        </Text>
      ) : null}

      <View style={[styles.scopeRow, total === null && styles.scopeRowFirst]} accessibilityRole="tablist">
        {(['admin', 'user'] as const).map((value) => {
          const active = scope === value;
          return (
            <AppPressable
              key={value}
              style={[styles.scopeBtn, active && styles.scopeBtnActive]}
              onPress={() => changeScope(value)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.scopeLabel, active && styles.scopeLabelActive]}>
                {value === 'admin' ? 'Admin actions' : 'User activity'}
              </Text>
            </AppPressable>
          );
        })}
      </View>

      <ScrollView
        ref={listRef}
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: Math.max(t.spacing[6], insets.bottom + t.spacing[2]) },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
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
      <View style={styles.searchBox}>
        <View style={styles.searchRow}>
          <View style={styles.searchField}>
            <FilterInput
              label="Search the audit log"
              value={draft}
              onChangeText={setDraft}
              placeholder="actor:sam action:festival.*"
              onSubmitEditing={applySearch}
            />
          </View>
          <Button label="Apply" size="sm" variant="secondary" onPress={applySearch} accessibilityHint="Searches the audit log with the text in the box" />
        </View>
        {draft.trim() !== applied ? <Text style={styles.rowHint}>Not applied yet. It applies when you stop typing, or tap Apply.</Text> : null}
        {exportNotice ? (
          <Text
            style={exportNotice.error ? styles.searchError : styles.rowHint}
            accessibilityRole={exportNotice.error ? 'alert' : 'text'}
            accessibilityLiveRegion="polite"
          >
            {exportNotice.text}
          </Text>
        ) : null}
        {submitErrors.map((message) => (
          <FieldError key={message} message={message} />
        ))}
        {parsed.tokens.length === 0 ? (
          <Text style={styles.rowHint}>Try: actor:sam · user:alex · action:festival.* · after:2026-10-01</Text>
        ) : (
          <View style={styles.chipWrap}>
            {parsed.tokens.map((token) => (
              <AppPressable
                key={token.raw}
                style={[styles.scopeBtn, styles.scopeBtnActive]}
                onPress={() => removeChip(token.raw)}
                accessibilityRole="button"
                accessibilityLabel={`Remove filter ${token.raw}`}
              >
                <Text style={[styles.scopeLabel, styles.scopeLabelActive]}>{token.raw} ×</Text>
              </AppPressable>
            ))}
          </View>
        )}
        <AppPressable
          style={styles.typeRow}
          onPress={() => setTypeOpen((v) => !v)}
          accessibilityRole="button"
          accessibilityState={{ expanded: typeOpen }}
          accessibilityLabel={`Filter by type, ${activeTypeLabel}`}
        >
          <Text style={styles.scopeLabel}>{`Filter by type: ${activeTypeLabel}`}</Text>
          <Ionicons name={typeOpen ? 'chevron-up' : 'chevron-down'} size={t.iconSize.sm} color={t.colors.text.muted} />
        </AppPressable>
        {typeOpen ? (
        <View style={styles.chipWrap} accessibilityLabel="Filter by action type">
          {AUDIT_ACTION_FILTERS.map((chip) => {
            const active = (parsed.filters.action ?? '') === chip.prefix;
            return (
              <AppPressable
                key={chip.label}
                style={[styles.scopeBtn, active && styles.scopeBtnActive]}
                onPress={() => applyQuery(setAuditQueryAction(applied, chip.prefix))}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.scopeLabel, active && styles.scopeLabelActive]}>{chip.label}</Text>
              </AppPressable>
            );
          })}
        </View>
        ) : null}
      </View>

        {loading ? (
          <LoadingState label="Loading audit log" />
        ) : error && entries.length === 0 ? (
          <LoadErrorState
            title="Couldn't load audit log"
            message={error}
            action={{ label: 'Try again', onPress: onRetry }}
          />
        ) : (
          <>
            {error ? (
              <Text style={styles.searchError} accessibilityRole="alert" accessibilityLiveRegion="polite">
                {`${error} Pull down to try again.`}
              </Text>
            ) : null}
            <View onLayout={(e) => (entriesY.current = e.nativeEvent.layout.y)}>
              <SectionLabel>
                {entries.length === 0
                  ? 'No entries'
                  : isPrevAvailable || nextCursor
                    ? `Page ${pageNumber}. Showing ${(pageNumber - 1) * PAGE_SIZE + 1}–${(pageNumber - 1) * PAGE_SIZE + entries.length}${total !== null ? ` of ${total.toLocaleString()}` : ''}`
                    : `${entries.length} entries`}
              </SectionLabel>
            </View>

            {entries.length === 0 ? (
              <View style={styles.card}>
                <View style={styles.row}>
                  <Text style={styles.rowHint}>
                    {hasActiveFilters
                      ? 'No entries match the current filters.'
                      : scope === 'admin'
                        ? 'No admin actions yet. Role changes, deletes and imports appear here.'
                        : 'No audit entries found.'}
                  </Text>
                </View>
              </View>
            ) : (
              <View style={styles.card}>
                {entries.map((entry, i) => {
                  const isExpanded = expandedIds.has(entry.id);
                  const isLast = i === entries.length - 1;
                  return (
                    <View key={entry.id ?? i}>
                      <Pressable
                        style={[styles.row, !isLast && styles.rowDivider]}
                        onPress={() => toggleExpand(entry.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`${auditActionLabel(entry.action)}${entry.status !== 'success' ? ' (failed)' : ''} by ${entry.actorUsername ?? 'System'}${entry.targetLabel ? `, ${entry.targetLabel}` : ''}, ${timeAgoFromIso(entry.createdAt)}. ${isExpanded ? 'Collapse' : 'Expand'} details.`}
                        accessibilityState={{ expanded: isExpanded }}
                      >
                        <View style={styles.rowBody}>
                          <Text style={styles.rowTitle} numberOfLines={isExpanded ? undefined : 1}>
                            {auditActionLabel(entry.action)}
                          </Text>
                          {entry.status !== 'success' ? <Text style={[styles.rowHint, styles.failedText]}>Failed</Text> : null}
                          <Text style={styles.rowHint} numberOfLines={2}>
                            {`${entry.actorUsername ?? 'System'}${entry.targetLabel ? ` · ${entry.targetLabel}` : ''} · ${timeAgoFromIso(entry.createdAt)}`}
                          </Text>
                          {isExpanded ? (
                            <View style={styles.detailBox}>
                              {describeAuditChanges(entry.details).map((c) => (
                                <Text key={c.field} style={styles.detailLine} selectable>
                                  {`${c.label}: ${c.before} to ${c.after}`}
                                </Text>
                              ))}
                              {entry.requestId ? (
                                <Text style={styles.detailLine} selectable>
                                  {`Request ID: ${entry.requestId}`}
                                </Text>
                              ) : null}
                              {entry.targetId ? (
                                <Text style={styles.detailLine} selectable>
                                  <Text style={styles.detailKey}>Target: </Text>
                                  {entry.targetType ? `${entry.targetType} ` : ''}
                                  {entry.targetId}
                                </Text>
                              ) : null}
                              {entry.actorId ? (
                                <Text style={styles.detailLine} selectable>
                                  <Text style={styles.detailKey}>Actor ID: </Text>
                                  {entry.actorId}
                                </Text>
                              ) : null}
                              <Text style={styles.detailLine} selectable>
                                <Text style={styles.detailKey}>Timestamp: </Text>
                                {new Date(entry.createdAt).toLocaleString()}
                              </Text>
                              {entry.details ? (
                                <>
                                  <AppPressable
                                    onPress={() => toggleRaw(entry.id)}
                                    style={styles.rawToggle}
                                    accessibilityRole="button"
                                    accessibilityState={{ expanded: rawIds.has(entry.id) }}
                                  >
                                    <Text style={styles.detailKey}>
                                      {rawIds.has(entry.id) ? 'Hide raw details' : 'Raw details'}
                                    </Text>
                                  </AppPressable>
                                  {rawIds.has(entry.id) ? (
                                    <Text style={styles.detailLine} selectable>
                                      {JSON.stringify(entry.details, null, 2)}
                                    </Text>
                                  ) : null}
                                </>
                              ) : null}
                            </View>
                          ) : null}
                        </View>
                        <Ionicons
                          name={isExpanded ? 'chevron-up' : 'chevron-down'}
                          size={t.iconSize.sm}
                          color={t.colors.text.muted}
                          accessibilityElementsHidden
                          importantForAccessibility="no-hide-descendants"
                        />
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            )}

            {/* Pagination controls */}
            {(isPrevAvailable || nextCursor) ? (
              <View style={styles.paginationRow}>
                <AppPressable
                  style={[styles.pageBtn, !isPrevAvailable && styles.pageBtnDisabled]}
                  onPress={goPrev}
                  disabled={!isPrevAvailable}
                  accessibilityRole="button"
                  accessibilityLabel="Previous page"
                  accessibilityState={{ disabled: !isPrevAvailable }}
                >
                  <Ionicons
                    name="chevron-back"
                    size={t.iconSize.sm}
                    color={isPrevAvailable ? t.colors.accent.aqua : t.colors.text.muted}
                  />
                  <Text style={[styles.pageBtnLabel, !isPrevAvailable && styles.pageBtnLabelDisabled]}>
                    Prev
                  </Text>
                </AppPressable>

                <AppPressable
                  style={[styles.pageBtn, !nextCursor && styles.pageBtnDisabled]}
                  onPress={goNext}
                  disabled={!nextCursor}
                  accessibilityRole="button"
                  accessibilityLabel="Next page"
                  accessibilityState={{ disabled: !nextCursor }}
                >
                  <Text style={[styles.pageBtnLabel, !nextCursor && styles.pageBtnLabelDisabled]}>
                    Next
                  </Text>
                  <Ionicons
                    name="chevron-forward"
                    size={t.iconSize.sm}
                    color={nextCursor ? t.colors.accent.aqua : t.colors.text.muted}
                  />
                </AppPressable>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Inline filter text-input (local to this screen — simpler than importing
// LabeledTextInput because we need tight spacing).
// ---------------------------------------------------------------------------

interface FilterInputProps {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  placeholder?: string;
  error?: string | null;
  keyboardType?: 'default' | 'numbers-and-punctuation';
  onSubmitEditing?: () => void;
}

function FilterInput({
  label,
  value,
  onChangeText,
  placeholder,
  error,
  keyboardType = 'default',
  onSubmitEditing,
}: FilterInputProps) {
  const t = useTokens();
  const styles = useFilterStyles();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, focused && styles.inputFocused, error ? styles.inputError : null]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={t.colors.text.placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType={keyboardType}
        returnKeyType="search"
        onSubmitEditing={onSubmitEditing}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        accessibilityLabel={label}
        accessibilityHint={error ?? undefined}
      />
      {error ? <FieldError message={error} /> : null}
    </View>
  );
}

const useFilterStyles = makeStyles((t) => ({
  field: {
    gap: t.spacing[1],
  },
  label: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
  },
  input: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    backgroundColor: t.colors.bg.primary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    minHeight: 44,
  },
  inputFocused: {
    borderColor: t.colors.accent.aqua,
  },
  inputError: {
    borderColor: t.colors.accent.coral,
  },
}));

const useStyles = makeStyles((t) => ({
  screen: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  headerSubtitle: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[4],
    paddingBottom: t.spacing[2],
  },
  scopeRowFirst: {
    paddingTop: t.spacing[4],
  },
  headerButton: {
    minHeight: 44,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerButtonText: {
    ...typeStyle('label', 600),
    color: t.colors.accent.aqua,
  },
  typeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    paddingHorizontal: t.spacing[4],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  scopeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[3],
  },
  scopeBtn: {
    minHeight: 44,
    paddingHorizontal: t.spacing[4],
    borderRadius: t.radii.default,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  scopeBtnActive: {
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.ring.aqua,
  },
  scopeLabel: {
    ...typeStyle('label', 600),
    color: t.colors.text.secondary,
  },
  scopeLabelActive: {
    color: t.colors.accent.aqua,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: t.spacing[2],
  },
  searchField: {
    flex: 1,
  },
  searchBox: {
    paddingBottom: t.spacing[3],
    gap: t.spacing[2],
  },
  searchError: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  filterApplyBtnDisabled: {
    opacity: 0.4,
  },
  scroll: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[6],
    gap: t.spacing[2],
  },
  card: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    minHeight: 56,
  },
  rowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border.default,
  },
  rowBody: {
    flex: 1,
    gap: t.spacing[1],
  },
  rowTitle: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  rowHint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  failedText: {
    color: t.colors.text.danger,
  },
  detailBox: {
    marginTop: t.spacing[2],
    padding: t.spacing[3],
    backgroundColor: t.colors.bg.primary,
    borderRadius: t.radii.sm,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    gap: t.spacing[1],
  },
  detailLine: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  rawToggle: {
    minHeight: 44,
    justifyContent: 'center',
  },
  detailKey: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
  },
  paginationRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: t.spacing[3],
    marginTop: t.spacing[2],
  },
  pageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    minHeight: 44,
    borderRadius: t.radii.default,
    backgroundColor: t.colors.bg.secondary,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  pageBtnDisabled: {
    opacity: 0.4,
  },
  pageBtnLabel: {
    ...typeStyle('label', 600),
    color: t.colors.accent.aqua,
  },
  pageBtnLabelDisabled: {
    color: t.colors.text.muted,
  },
}));
