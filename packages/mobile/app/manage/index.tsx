import { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, Share, Platform, TextInput, type ScrollViewInstance } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { deleteAdminFestival, fetchDeleteImpact, mapErrorToUserMessage, withReauth } from '@festie/shared/services';
import {
  canEditOrgFestival,
  fetchManageFestivals,
  fetchManageMe,
  isOrgOwner,
  organizerFestivalDates,
  organizerFestivalStatus,
  organizerPublicLink,
  type ManageFestival,
  type ManageOrganization,
} from '@festie/shared/services/organizer';
import { ACCOUNT_COPY } from '@festie/shared/constants';
import { useResendVerification, useVerificationSent } from '@festie/shared/hooks';
import { ORGANIZER_COPY as COPY } from '@festie/shared/constants/organizerCopy';
import { useAuthStore } from '@festie/shared/stores';
import { describeDeletedFestivals, describeDeleteImpact, filterFestivals, formatFestivalDateRange, nativeSharePayload } from '@festie/shared/utils';
import Button from '../../components/Button';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LiveText from '../../components/LiveText';
import LoadingState from '../../components/LoadingState';
import { ConfirmDialog, FilterChip, useNoticeScroll, useReauthPrompt } from '../../components/admin';
import FestivalLinkQRSheet from '../../components/manage/FestivalLinkQRSheet';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { TAB_ROLE } from '../../lib/tabRole';

/**
 * Organizer home on mobile: the screen behind Account > Manage your festivals. It mirrors the web /manage
 * states. GET /manage/me first claims every pending membership that matches the confirmed email. Edit
 * (View for a viewer or a paused organization) and Announcements open the admin screens in `manage` scope.
 * Team, Artists, Organization profile and (owner only) Activity open their own manage screens for the current
 * organization. A long festival list gets a search field.
 */

/** Web ManageFestivalList.tsx SEARCH_FROM: the search field shows once the organization has more festivals than this. */
const SEARCH_FROM = 8;
const SCREEN_OPTIONS = { title: COPY.title, headerShown: true } as const;

type Me = { emailConfirmed: boolean; organizations: ManageOrganization[] };

export default function ManageScreen() {
  const styles = useStyles();
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const organizerPlatform = useAuthStore((s) => s.user?.organizerPlatform);

  const [me, setMe] = useState<Me | null>(null);
  const [meError, setMeError] = useState<unknown>(null);
  const [orgId, setOrgId] = useState('');
  const [festivals, setFestivals] = useState<ManageFestival[] | null>(null);
  const [festivalsError, setFestivalsError] = useState<unknown>(null);
  const [query, setQuery] = useState('');
  const { busy: resending, sent: resent, error: resendError, resend } = useResendVerification(COPY.resendFailed);
  const { cooldown } = useVerificationSent();
  const resendNote = resendError ? { text: resendError, error: true } : resent && !resending ? { text: ACCOUNT_COPY.verifySent, error: false } : null;
  const [qr, setQr] = useState<{ name: string; link: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; name: string; message: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteNote, setDeleteNote] = useState<{ text: string; error: true } | null>(null);
  const scrollRef = useNoticeScroll<ScrollViewInstance>(deleteNote);
  const { askPassword: askReauthPassword, reauthDialog } = useReauthPrompt();

  const loadMe = useCallback(async () => {
    setMeError(null);
    try {
      setMe(await fetchManageMe());
    } catch (error) {
      setMeError(error);
    }
  }, []);

  const loadFestivals = useCallback(async () => {
    setFestivalsError(null);
    setFestivals(null);
    try {
      setFestivals(await fetchManageFestivals());
    } catch (error) {
      setFestivalsError(error);
    }
  }, []);

  const confirmed = me?.emailConfirmed;
  useEffect(() => {
    if (organizerPlatform === false) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once fetch of the member's organizations.
    void loadMe();
  }, [organizerPlatform, loadMe]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch the festivals once the email is confirmed.
    if (confirmed) void loadFestivals();
  }, [confirmed, loadFestivals]);

  const share = (festival: ManageFestival, link: string) => {
    Share.share(nativeSharePayload(COPY.shareText(festival.name), link, Platform.OS === 'ios')).catch(() => undefined);
  };

  const askDelete = async (festival: ManageFestival) => {
    setDeleteNote(null);
    let message: string;
    try {
      message = describeDeleteImpact(await fetchDeleteImpact(festival.id, 'manage'), 'manage');
    } catch (error) {
      setDeleteNote({ text: mapErrorToUserMessage(error, COPY.deleteFailed), error: true });
      return;
    }
    setPendingDelete({ id: festival.id, name: festival.name, message });
  };

  const doDelete = async () => {
    if (!pendingDelete) return;
    const { id } = pendingDelete;
    setDeleting(true);
    setPendingDelete(null);
    try {
      await withReauth(async () => {
        await deleteAdminFestival(id, 'manage');
        return true;
      }, askReauthPassword);
      await loadFestivals();
    } catch (error) {
      setDeleteNote({ text: mapErrorToUserMessage(error, COPY.deleteFailed), error: true });
    } finally {
      setDeleting(false);
    }
  };

  const shell = (children: React.ReactNode) => (
    <View style={styles.screen}>
      <Stack.Screen options={SCREEN_OPTIONS} />
      {children}
    </View>
  );

  if (organizerPlatform === false) {
    return shell(<EmptyState icon="pause-circle-outline" title={COPY.paused.title} message={COPY.paused.message} />);
  }
  if (!me && !meError) return shell(<LoadingState label={COPY.loading} />);
  if (!me) {
    return shell(
      <LoadErrorState
        title={COPY.loadError.title}
        message={mapErrorToUserMessage(meError, COPY.loadError.fallback)}
        action={{ label: COPY.retry, onPress: () => void loadMe() }}
      />,
    );
  }

  const organizations = me.organizations;
  const current = organizations.find((o) => o.id === orgId) ?? organizations[0];
  const canEdit = !!current && canEditOrgFestival(current.role) && current.status !== 'suspended';
  // The server lets only an owner create a festival, as on the web.
  const canCreate = canEdit && isOrgOwner(current.role);
  const mine = (festivals ?? []).filter((f) => !f.deleted && f.organizationId === current?.id);
  // A carried-over query keeps the field visible so it can always be edited or cleared.
  const searchable = mine.length > SEARCH_FROM || query.trim() !== '';
  const shown = filterFestivals(mine, query);
  const qrFestival = qr ? mine.find((f) => organizerPublicLink(f.slug) === qr.link) : undefined;

  const confirmBanner = !me.emailConfirmed ? (
    <View style={styles.banner} accessibilityRole="alert">
      <Text style={styles.body}>{COPY.confirmEmail}</Text>
      <Button
        label={COPY.resend}
        variant="secondary"
        size="sm"
        style={styles.start}
        disabled={resending || cooldown > 0}
        accessibilityValue={cooldown > 0 ? { text: ACCOUNT_COPY.verifyCooldownA11y(cooldown) } : undefined}
        onPress={() => void resend()}
      />
      {resendNote ? (
        <LiveText kind={resendNote.error ? 'error' : 'status'} style={styles.body}>
          {resendNote.text}
        </LiveText>
      ) : null}
    </View>
  ) : null;

  let body: React.ReactNode;
  if (!current) {
    // An unconfirmed email is why nothing shows yet; the banner above already says so.
    body = me.emailConfirmed ? <EmptyState icon="business-outline" title={COPY.noOrganization.title} message={COPY.noOrganization.message} /> : null;
  } else if (festivalsError) {
    body = (
      <LoadErrorState
        title={COPY.festivalsError.title}
        message={mapErrorToUserMessage(festivalsError, COPY.festivalsError.fallback)}
        action={{ label: COPY.retry, onPress: () => void loadFestivals() }}
      />
    );
  } else if (!festivals) {
    body = me.emailConfirmed ? <LoadingState label={COPY.festivalsLoading} /> : null;
  } else if (mine.length === 0) {
    const empty =
      describeDeletedFestivals(festivals.filter((f) => f.organizationId === current.id)) ??
      (canCreate ? COPY.noFestivalsCanCreate : COPY.noFestivals);
    body = <EmptyState icon="calendar-outline" title={empty.title} message={empty.message} />;
  } else {
    body = shown.length === 0 ? (
      <Text style={styles.body}>{COPY.searchNoMatch(query.trim())}</Text>
    ) : shown.map((festival) => {
      const status = organizerFestivalStatus(festival);
      const link = status.state === 'live' ? organizerPublicLink(festival.slug) : null;
      const owner = current.role === 'owner';
      const announcementsOpen = owner && status.state === 'live' && current.status === 'active';
      const interestOpen = owner && current.verified && status.state === 'live';
      const canDelete = owner && current.status !== 'suspended' && !festival.published;
      return (
        <View key={festival.id} style={styles.card}>
          <Text style={styles.cardTitle}>{festival.name}</Text>
          <Text style={styles.chip}>{status.chip}</Text>
          {festival.location ? <Text style={styles.meta}>{festival.location}</Text> : null}
          <Text style={styles.meta}>{organizerFestivalDates(festival)}</Text>
          <View style={styles.actions}>
            <Button
              label={canEdit ? COPY.edit : COPY.view}
              variant="secondary"
              size="sm"
              accessibilityLabel={canEdit ? COPY.editA11y(festival.name) : COPY.viewA11y(festival.name)}
              onPress={() => router.push({ pathname: '/admin/festival-edit', params: { id: festival.id, scope: 'manage', orgId: current.id } })}
            />
            {announcementsOpen ? (
              <Button
                label={COPY.announcements}
                variant="secondary"
                size="sm"
                accessibilityLabel={COPY.announcementsA11y(festival.name)}
                onPress={() =>
                  router.push({
                    pathname: '/admin/festival-announcements',
                    params: { id: festival.id, scope: 'manage', name: festival.name, pushAllowed: current.verified ? '1' : '0' },
                  })
                }
              />
            ) : null}
            {interestOpen ? (
              <Button
                label={COPY.interest}
                variant="secondary"
                size="sm"
                accessibilityLabel={COPY.interestA11y(festival.name)}
                onPress={() => router.push({ pathname: '/manage/interest', params: { id: festival.id, name: festival.name } })}
              />
            ) : null}
            {link ? (
              <Button label={COPY.sharePublicLink} variant="secondary" size="sm" accessibilityLabel={COPY.shareA11y(festival.name)} onPress={() => share(festival, link)} />
            ) : null}
            {link ? (
              <Button label={COPY.qrCode} variant="secondary" size="sm" accessibilityLabel={COPY.qrA11y(festival.name)} onPress={() => setQr({ name: festival.name, link })} />
            ) : null}
            {canDelete ? (
              <Button label={COPY.deleteDraft} variant="dangerOutline" size="sm" disabled={deleting} accessibilityLabel={COPY.deleteDraftA11y(festival.name)} onPress={() => void askDelete(festival)} />
            ) : null}
          </View>
        </View>
      );
    });
  }

  return shell(
    <ScrollView ref={scrollRef} contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
      {confirmBanner}
      {organizations.length > 1 ? <Text style={styles.meta}>{COPY.organization}</Text> : null}
      {organizations.length > 1 ? (
        <View style={styles.actions} accessibilityRole="tablist">
          {organizations.map((org) => (
            <FilterChip
              key={org.id}
              label={org.name}
              active={org.id === current?.id}
              accessibilityRole={TAB_ROLE}
              accessibilityState={{ selected: org.id === current?.id }}
              onPress={() => setOrgId(org.id)}
            />
          ))}
        </View>
      ) : current ? (
        <Text style={styles.meta}>
          {COPY.organization}: {current.name}
        </Text>
      ) : null}
      {current ? (
        <View style={styles.actions}>
          <Button
            label={COPY.team}
            variant="secondary"
            size="sm"
            accessibilityLabel={COPY.teamA11y}
            onPress={() => router.push({ pathname: '/manage/team', params: { orgId: current.id } })}
          />
          <Button
            label={COPY.artists}
            variant="secondary"
            size="sm"
            accessibilityLabel={COPY.artistsA11y}
            onPress={() => router.push({ pathname: '/manage/artists', params: { orgId: current.id } })}
          />
          <Button
            label={COPY.profile}
            variant="secondary"
            size="sm"
            accessibilityLabel={COPY.profileA11y}
            onPress={() => router.push({ pathname: '/manage/profile', params: { orgId: current.id } })}
          />
          {current.role === 'owner' ? (
            <Button
              label={COPY.activity}
              variant="secondary"
              size="sm"
              accessibilityLabel={COPY.activityA11y}
              onPress={() => router.push({ pathname: '/manage/activity', params: { orgId: current.id, role: current.role } })}
            />
          ) : null}
        </View>
      ) : null}
      {canCreate ? (
        <Button label={COPY.newFestival} onPress={() => router.push({ pathname: '/admin/festival-edit', params: { scope: 'manage', orgId: current.id } })} />
      ) : null}
      {deleteNote ? (
        <Text style={styles.body} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {deleteNote.text}
        </Text>
      ) : null}
      {searchable && festivals ? (
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder={COPY.searchFestivals}
          placeholderTextColor={t.colors.text.muted}
          accessibilityLabel={COPY.searchFestivals}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          maxLength={100}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        />
      ) : null}
      {body}
      <FestivalLinkQRSheet visible={qr !== null} name={qr?.name ?? ''} dates={formatFestivalDateRange(qrFestival?.startDate, qrFestival?.endDate)} link={qr?.link ?? ''} onClose={() => setQr(null)} />
      <ConfirmDialog
        visible={pendingDelete !== null}
        title={pendingDelete ? COPY.deleteTitle(pendingDelete.name) : ''}
        message={pendingDelete?.message ?? ''}
        confirmLabel={deleting ? COPY.deleting : COPY.deleteConfirm}
        destructive
        onConfirm={() => void doDelete()}
        onCancel={() => setPendingDelete(null)}
      />
      {reauthDialog}
    </ScrollView>,
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.colors.bg.primary },
  scroll: { width: '100%', maxWidth: 600, alignSelf: 'center', padding: t.spacing[4], gap: t.spacing[3] },
  banner: { borderWidth: 1, borderColor: t.colors.border.default, borderRadius: 12, padding: t.spacing[3], gap: t.spacing[2] },
  card: { borderWidth: 1, borderColor: t.colors.border.default, borderRadius: 12, padding: t.spacing[4], gap: t.spacing[2] },
  cardTitle: { ...typeStyle('body', 600), color: t.colors.text.primary },
  chip: { ...typeStyle('caption', 600), color: t.colors.text.secondary },
  meta: { ...typeStyle('caption'), color: t.colors.text.muted },
  body: { ...typeStyle('body'), color: t.colors.text.primary },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[2] },
  searchInput: {
    ...typeStyle('body'),
    minHeight: 44,
    color: t.colors.text.primary,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    borderRadius: 12,
    paddingHorizontal: t.spacing[3],
  },
  start: { alignSelf: 'flex-start' },
}));
