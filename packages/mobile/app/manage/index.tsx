import { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, Share, Platform, TextInput } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { deleteAdminFestival, fetchDeleteImpact, mapErrorToUserMessage, withReauth } from '@festie/shared/services';
import {
  canEditOrgFestival,
  fetchManageFestivals,
  fetchManageMe,
  organizerFestivalDates,
  organizerFestivalStatus,
  organizerPublicLink,
  type ManageFestival,
  type ManageOrganization,
} from '@festie/shared/services/organizer';
import { ACCOUNT_COPY } from '@festie/shared/constants';
import { ORGANIZER_COPY as COPY } from '@festie/shared/constants/organizerCopy';
import { useAuthStore } from '@festie/shared/stores';
import { describeDeleteImpact, filterFestivals, nativeSharePayload } from '@festie/shared/utils';
import AppPressable from '../../components/AppPressable';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import { ConfirmDialog, useReauthPrompt } from '../../components/admin';
import FestivalLinkQRSheet from '../../components/manage/FestivalLinkQRSheet';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';

/**
 * Organizer home on mobile: the screen behind Account > Manage your festivals. It mirrors the web /manage
 * states. GET /manage/me first claims every pending membership that matches the confirmed email. Edit and
 * Announcements open the admin screens in `manage` scope. Team, Artists, Organization profile and (owner only)
 * Activity open their own manage screens for the current organization. A long festival list gets a search field.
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
  const resendVerification = useAuthStore((s) => s.resendVerification);

  const [me, setMe] = useState<Me | null>(null);
  const [meError, setMeError] = useState<unknown>(null);
  const [orgId, setOrgId] = useState('');
  const [festivals, setFestivals] = useState<ManageFestival[] | null>(null);
  const [festivalsError, setFestivalsError] = useState<unknown>(null);
  const [query, setQuery] = useState('');
  const [resending, setResending] = useState(false);
  const [resendNote, setResendNote] = useState<string | null>(null);
  const [qr, setQr] = useState<{ name: string; link: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; name: string; message: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteNote, setDeleteNote] = useState<string | null>(null);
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

  const resend = async () => {
    setResending(true);
    setResendNote(null);
    try {
      await resendVerification();
      setResendNote(ACCOUNT_COPY.verifySent);
    } catch (error) {
      setResendNote(mapErrorToUserMessage(error, COPY.resendFailed));
    } finally {
      setResending(false);
    }
  };

  const share = (festival: ManageFestival, link: string) => {
    Share.share(nativeSharePayload(COPY.shareText(festival.name), link, Platform.OS === 'ios')).catch(() => undefined);
  };

  const askDelete = async (festival: ManageFestival) => {
    setDeleteNote(null);
    let message: string;
    try {
      message = describeDeleteImpact(await fetchDeleteImpact(festival.id, 'manage'), 'manage');
    } catch (error) {
      setDeleteNote(mapErrorToUserMessage(error, COPY.deleteFailed));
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
      setDeleteNote(mapErrorToUserMessage(error, COPY.deleteFailed));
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
  const canCreate = !!current && canEditOrgFestival(current.role) && current.status !== 'suspended';
  const mine = (festivals ?? []).filter((f) => !f.deleted && f.organizationId === current?.id);
  // A carried-over query keeps the field visible so it can always be edited or cleared.
  const searchable = mine.length > SEARCH_FROM || query.trim() !== '';
  const shown = filterFestivals(mine, query);

  const confirmBanner = !me.emailConfirmed ? (
    <View style={styles.banner} accessibilityRole="alert">
      <Text style={styles.body}>{COPY.confirmEmail}</Text>
      <AppPressable style={styles.button} disabled={resending} onPress={() => void resend()} accessibilityRole="button" accessibilityLabel={COPY.resend}>
        <Text style={styles.buttonText}>{COPY.resend}</Text>
      </AppPressable>
      {resendNote ? <Text style={styles.body}>{resendNote}</Text> : null}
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
    const empty = canCreate ? COPY.noFestivalsCanCreate : COPY.noFestivals;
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
            <AppPressable
              style={styles.button}
              accessibilityRole="button"
              accessibilityLabel={COPY.editA11y(festival.name)}
              onPress={() => router.push({ pathname: '/admin/festival-edit', params: { id: festival.id, scope: 'manage', orgId: current.id } })}
            >
              <Text style={styles.buttonText}>{COPY.edit}</Text>
            </AppPressable>
            {announcementsOpen ? (
              <AppPressable
                style={styles.button}
                accessibilityRole="button"
                accessibilityLabel={COPY.announcementsA11y(festival.name)}
                onPress={() =>
                  router.push({
                    pathname: '/admin/festival-announcements',
                    params: { id: festival.id, scope: 'manage', name: festival.name, pushAllowed: current.verified ? '1' : '0' },
                  })
                }
              >
                <Text style={styles.buttonText}>{COPY.announcements}</Text>
              </AppPressable>
            ) : null}
            {interestOpen ? (
              <AppPressable
                style={styles.button}
                accessibilityRole="button"
                accessibilityLabel={COPY.interestA11y(festival.name)}
                onPress={() => router.push({ pathname: '/manage/interest', params: { id: festival.id, name: festival.name } })}
              >
                <Text style={styles.buttonText}>{COPY.interest}</Text>
              </AppPressable>
            ) : null}
            {link ? (
              <AppPressable style={styles.button} accessibilityRole="button" accessibilityLabel={COPY.shareA11y(festival.name)} onPress={() => share(festival, link)}>
                <Text style={styles.buttonText}>{COPY.sharePublicLink}</Text>
              </AppPressable>
            ) : null}
            {link ? (
              <AppPressable style={styles.button} accessibilityRole="button" accessibilityLabel={COPY.qrA11y(festival.name)} onPress={() => setQr({ name: festival.name, link })}>
                <Text style={styles.buttonText}>{COPY.qrCode}</Text>
              </AppPressable>
            ) : null}
            {canDelete ? (
              <AppPressable style={styles.button} disabled={deleting} accessibilityRole="button" accessibilityLabel={COPY.deleteDraftA11y(festival.name)} onPress={() => void askDelete(festival)}>
                <Text style={styles.buttonText}>{COPY.deleteDraft}</Text>
              </AppPressable>
            ) : null}
          </View>
        </View>
      );
    });
  }

  return shell(
    <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 24 }]}>
      {confirmBanner}
      {organizations.length > 1 ? <Text style={styles.meta}>{COPY.organization}</Text> : null}
      {organizations.length > 1 ? (
        <View style={styles.actions} accessibilityRole="tablist">
          {organizations.map((org) => (
            <AppPressable
              key={org.id}
              style={[styles.button, org.id === current?.id ? styles.buttonActive : null]}
              accessibilityRole="tab"
              accessibilityState={{ selected: org.id === current?.id }}
              onPress={() => setOrgId(org.id)}
            >
              <Text style={styles.buttonText}>{org.name}</Text>
            </AppPressable>
          ))}
        </View>
      ) : current ? (
        <Text style={styles.meta}>
          {COPY.organization}: {current.name}
        </Text>
      ) : null}
      {current ? (
        <View style={styles.actions}>
          <AppPressable
            style={styles.button}
            accessibilityRole="button"
            accessibilityLabel={COPY.teamA11y}
            onPress={() => router.push({ pathname: '/manage/team', params: { orgId: current.id } })}
          >
            <Text style={styles.buttonText}>{COPY.team}</Text>
          </AppPressable>
          <AppPressable
            style={styles.button}
            accessibilityRole="button"
            accessibilityLabel={COPY.artistsA11y}
            onPress={() => router.push({ pathname: '/manage/artists', params: { orgId: current.id } })}
          >
            <Text style={styles.buttonText}>{COPY.artists}</Text>
          </AppPressable>
          <AppPressable
            style={styles.button}
            accessibilityRole="button"
            accessibilityLabel={COPY.profileA11y}
            onPress={() => router.push({ pathname: '/manage/profile', params: { orgId: current.id } })}
          >
            <Text style={styles.buttonText}>{COPY.profile}</Text>
          </AppPressable>
          {current.role === 'owner' ? (
            <AppPressable
              style={styles.button}
              accessibilityRole="button"
              accessibilityLabel={COPY.activityA11y}
              onPress={() => router.push({ pathname: '/manage/activity', params: { orgId: current.id, role: current.role } })}
            >
              <Text style={styles.buttonText}>{COPY.activity}</Text>
            </AppPressable>
          ) : null}
        </View>
      ) : null}
      {canCreate ? (
        <AppPressable
          style={[styles.button, styles.buttonActive]}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/admin/festival-edit', params: { scope: 'manage', orgId: current.id } })}
        >
          <Text style={styles.buttonText}>{COPY.newFestival}</Text>
        </AppPressable>
      ) : null}
      {deleteNote ? (
        <Text style={styles.body} accessibilityRole="alert">
          {deleteNote}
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
      <FestivalLinkQRSheet visible={qr !== null} name={qr?.name ?? ''} link={qr?.link ?? ''} onClose={() => setQr(null)} />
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
  button: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: t.spacing[4],
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  searchInput: {
    ...typeStyle('body'),
    minHeight: 44,
    color: t.colors.text.primary,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    borderRadius: 12,
    paddingHorizontal: t.spacing[3],
  },
  buttonActive: { backgroundColor: t.colors.bg.card },
  buttonText: { ...typeStyle('body', 600), color: t.colors.text.primary },
}));
