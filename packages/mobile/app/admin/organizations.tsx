import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, FlatList, RefreshControl, ScrollView } from 'react-native';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  createOrganization,
  fetchOrganizations,
  fetchReviewQueue,
  mapErrorToUserMessage,
  type AdminOrganization,
  type OrgKind,
} from '@festie/shared/services';
import { useAuthStore } from '@festie/shared/stores';
import { orgStatusLabel } from '@festie/shared/utils';
import AppPressable from '../../components/AppPressable';
import SectionLabel from '../../components/SectionLabel';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import Button from '../../components/Button';
import SheetShell from '../../components/SheetShell';
import { FieldError, LabeledTextInput } from '../../components/admin/AdminFields';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';

/**
 * Admin — Organizations. The native mirror of the Organizations section of the
 * web admin (packages/web/src/components/admin/AdminOrganizations.tsx).
 * GET /admin/organizations, a status filter, a No owner filter, a Create sheet
 * (POST /admin/organizations) and a row that opens /admin/organization-detail.
 * Review queue and held alerts live on /admin/publish-requests; a row at the top links there with their counts. Hidden when ORGANIZER_PLATFORM_ENABLED is
 * off (user.organizerPlatform === false), as on the web.
 *
 * Route: /admin/organizations.
 */

const STATUS_FILTERS = [
  { value: '', label: 'All' },
  { value: 'pending', label: orgStatusLabel('pending') },
  { value: 'active', label: 'Active' },
  { value: 'suspended', label: 'Suspended' },
] as const;

const KINDS: readonly { value: OrgKind; label: string }[] = [
  { value: 'venue', label: 'Venue' },
  { value: 'promoter', label: 'Promoter' },
  { value: 'other', label: 'Other' },
];

const labelCase = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

function orgSubLine(o: AdminOrganization): string {
  const parts = [labelCase(o.kind), orgStatusLabel(o.status)];
  if (o.verifiedAt) parts.push('Verified');
  if (o.ownerCount === 0) parts.push('No owner');
  if (o.pendingCount) parts.push(`${o.pendingCount} waiting to join`);
  return parts.join(' · ');
}

export default function AdminOrganizationsScreen() {
  const t = useTokens();
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const organizerPlatform = useAuthStore((s) => s.user?.organizerPlatform);

  const [orgs, setOrgs] = useState<AdminOrganization[]>([]);
  // Review queue size for the Publish requests row; a failed fetch hides the counts, not the row.
  const [queue, setQueue] = useState<{ requests: number; held: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const loadedOnce = useRef(false);
  const [status, setStatus] = useState('');
  const [ownerless, setOwnerless] = useState(false);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<OrgKind>('venue');
  const [website, setWebsite] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(false);
    try {
      const [rows, review] = await Promise.all([fetchOrganizations(), fetchReviewQueue().catch(() => null)]);
      setOrgs(Array.isArray(rows) ? rows : []);
      setQueue(review ? { requests: review.requests.length, held: review.held.length } : null);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin || organizerPlatform === false) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once guard: nothing to fetch, so clear the initial loading flag.
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    load().finally(() => {
      if (!cancelled) setLoading(false);
      loadedOnce.current = true;
    });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, organizerPlatform, load]);

  // Coming back from a created or edited organization: reload quietly so status chips are not stale.
  useFocusEffect(
    useCallback(() => {
      if (loadedOnce.current && isAdmin && organizerPlatform !== false) void load();
    }, [isAdmin, organizerPlatform, load]),
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void load().finally(() => setRefreshing(false));
  }, [load]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return orgs.filter(
      (o) =>
        (!status || o.status === status) &&
        (!ownerless || o.ownerCount === 0) &&
        (!needle || o.name.toLowerCase().includes(needle)),
    );
  }, [orgs, status, ownerless, query]);

  const create = useCallback(async () => {
    setCreating(true);
    setCreateError(null);
    try {
      const created = await createOrganization({ name: name.trim(), kind, website: website.trim() || null });
      setSheetOpen(false);
      setName('');
      setWebsite('');
      router.push(`/admin/organization-detail?id=${encodeURIComponent(created.id)}`);
    } catch (err) {
      setCreateError(mapErrorToUserMessage(err, "Couldn't create the organization. Try again."));
    } finally {
      setCreating(false);
    }
  }, [name, kind, website, router]);

  // The server sends one message; put it under the field it names. An unnamed failure stays above the button.
  const websiteError = createError && /website|url|https?/i.test(createError) ? createError : null;
  const nameError = !websiteError && createError && /name|already|exists|taken/i.test(createError) ? createError : null;
  const formError = createError && !websiteError && !nameError ? createError : null;

  const header = <Stack.Screen options={{ headerShown: true, title: 'Organizations' }} />;

  if (!isAdmin || organizerPlatform === false) {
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
        <LoadingState label="Loading organizations" />
        {header}
      </View>
    );
  }

  if (error && orgs.length === 0) {
    return (
      <View style={styles.screen}>
        <LoadErrorState
          title="Couldn't load organizations"
          message="Something went wrong reaching the server."
          action={{ label: 'Try again', onPress: () => { setLoading(true); void load().finally(() => setLoading(false)); } }}
        />
        {header}
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <FlatList
        data={visible}
        keyExtractor={(o) => o.id}
        contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(t.spacing[6], insets.bottom + t.spacing[2]) }]}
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
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            {error ? (
              <Text style={styles.errorText} accessibilityRole="alert" accessibilityLiveRegion="polite">
                Couldn't refresh organizations. Pull down to try again.
              </Text>
            ) : null}
            <AppPressable
              style={styles.row}
              activeOpacity={0.7}
              onPress={() => router.push('/admin/publish-requests')}
              accessibilityRole="button"
              accessibilityLabel={`Publish requests${queue ? `, ${queue.requests} waiting for review, ${queue.held} held alerts` : ''}`}
            >
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>{queue?.requests ? `Publish requests (${queue.requests})` : 'Publish requests'}</Text>
                {queue ? (
                  <Text style={styles.rowHint}>
                    {queue.requests} waiting for review · {queue.held} held alert{queue.held === 1 ? '' : 's'}
                  </Text>
                ) : null}
              </View>
              <Ionicons name="chevron-forward" size={t.iconSize.sm} color={t.colors.text.secondary} />
            </AppPressable>
            <SectionLabel>Organizations ({visible.length})</SectionLabel>
            <Button
              label="Create organization"
              icon="add"
              variant="secondary"
              onPress={() => {
                setCreateError(null);
                setSheetOpen(true);
              }}
            />
            <LabeledTextInput
              label="Search organizations"
              value={query}
              onChangeText={setQuery}
              placeholder="Organization name"
              autoCapitalize="none"
              maxLength={80}
            />
            <View style={styles.filters}>
              {STATUS_FILTERS.map((f) => (
                <AppPressable
                  key={f.value}
                  style={[styles.chip, status === f.value && styles.chipActive]}
                  activeOpacity={0.7}
                  onPress={() => setStatus(f.value)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: status === f.value }}
                  accessibilityLabel={`Show ${f.label} organizations`}
                >
                  <Text style={[styles.chipText, status === f.value && styles.chipTextActive]}>{f.label}</Text>
                </AppPressable>
              ))}
              <AppPressable
                style={[styles.chip, ownerless && styles.chipActive]}
                activeOpacity={0.7}
                onPress={() => setOwnerless((v) => !v)}
                accessibilityRole="button"
                accessibilityState={{ selected: ownerless }}
                accessibilityLabel="Only organizations with no owner"
              >
                <Text style={[styles.chipText, ownerless && styles.chipTextActive]}>No owner</Text>
              </AppPressable>
            </View>
          </View>
        }
        renderItem={({ item: o }) => (
          <AppPressable
            style={styles.row}
            activeOpacity={0.7}
            onPress={() => router.push(`/admin/organization-detail?id=${encodeURIComponent(o.id)}`)}
            accessibilityRole="button"
            accessibilityLabel={`Open ${o.name}, ${orgSubLine(o)}`}
          >
            <View style={styles.rowBody}>
              <Text style={styles.rowTitle} numberOfLines={1}>
                {o.name}
              </Text>
              <Text style={styles.rowHint}>{orgSubLine(o)}</Text>
              <Text style={styles.rowHint}>
                {o.memberCount ?? 0} member{o.memberCount === 1 ? '' : 's'} · {o.festivalCount ?? 0} festival
                {o.festivalCount === 1 ? '' : 's'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={t.iconSize.sm} color={t.colors.text.secondary} />
          </AppPressable>
        )}
        ListEmptyComponent={
          <EmptyState
            icon="business-outline"
            title="No organizations found"
            message={status || ownerless || query.trim() ? 'No organization matches this filter.' : 'No organization has been created yet.'}
          />
        }
      />
      <SheetShell visible={sheetOpen} onClose={() => setSheetOpen(false)} backdropLabel="Close create organization" keyboardAvoiding maxHeight="85%">
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetBody}>
          <Text style={styles.rowTitle}>Create an organization</Text>
          <LabeledTextInput label="Organization name" value={name} onChangeText={setName} maxLength={80} error={nameError} />
          <Text style={styles.kindLabel}>Kind</Text>
          <View style={styles.filters} accessibilityRole="radiogroup" accessibilityLabel="Kind">
            {KINDS.map((k) => (
              <AppPressable
                key={k.value}
                style={[styles.chip, kind === k.value && styles.chipActive]}
                activeOpacity={0.7}
                onPress={() => setKind(k.value)}
                accessibilityRole="radio"
                accessibilityState={{ checked: kind === k.value }}
                accessibilityLabel={`Kind: ${k.label}`}
              >
                <Text style={[styles.chipText, kind === k.value && styles.chipTextActive]}>{k.label}</Text>
              </AppPressable>
            ))}
          </View>
          <LabeledTextInput
            label="Website (https, optional)"
            value={website}
            onChangeText={setWebsite}
            placeholder="https://"
            autoCapitalize="none"
            keyboardType="url"
            maxLength={2048}
            error={websiteError}
          />
          {formError ? <FieldError message={formError} /> : null}
          {name.trim().length < 2 ? <Text style={styles.rowHint}>Enter a name of at least 2 characters.</Text> : null}
          <Button
            label="Create organization"
            loadingLabel="Creating…"
            loading={creating}
            disabled={creating || name.trim().length < 2}
            onPress={() => void create()}
          />
        </ScrollView>
      </SheetShell>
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
    paddingTop: t.spacing[4],
    paddingBottom: t.spacing[6],
    gap: t.spacing[2],
  },
  sheetBody: { gap: t.spacing[3], paddingHorizontal: t.spacing[4] },
  kindLabel: { ...typeStyle('label', 600), color: t.colors.text.secondary },
  headerBlock: { gap: t.spacing[2] },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[2] },
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  chipActive: { borderColor: t.colors.accent.aqua, backgroundColor: t.colors.ring.aqua },
  chipText: { ...typeStyle('label'), color: t.colors.text.secondary },
  chipTextActive: { color: t.colors.accent.aqua },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    padding: t.spacing[4],
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  rowBody: { flex: 1, gap: t.spacing[1] },
  rowTitle: { ...typeStyle('title', 600), color: t.colors.text.primary },
  rowHint: { ...typeStyle('caption'), color: t.colors.text.secondary },
  errorText: { ...typeStyle('caption'), color: t.colors.text.danger },
}));
