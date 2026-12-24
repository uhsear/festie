// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { collectAuthoredRecords } from './account-export-records';
import { isoOrNull } from './db/connection';
import type { Identity } from './db/stores/identities';
import { buildAvatarUrl } from './helpers/export-utils';
import type { RouteDeps } from './types';

/**
 * Collect all user data for GDPR export (exportVersion 1.2). Gathers the
 * account (email and when it was verified, display name, date of birth, terms
 * acceptance, photo address, payment handles, sharing settings), profiles with
 * picks, notes and reminders, device tokens, crews, sessions with their device
 * label, notification preferences, topic subscriptions, linked Google, Apple
 * and Discord sign-ins, and the crew statuses the user has posted (with their
 * stored location). Then the records the user wrote
 * (lib/account-export-records.ts): ratings, caught sets, followed festivals,
 * expenses, polls created, poll votes, packing items, ride offers and seats,
 * meeting points, crew activity, calendar feeds, payment reminders sent, crew
 * days and meet-up "I'll be there" taps.
 */
export async function collectGdprData(
  userId: string,
  currentUser: {
    id: string;
    username: string;
    email?: string | null;
    displayName?: string | null;
    dateOfBirth?: string | null;
    venmoHandle?: string | null;
    cashappCashtag?: string | null;
    paypalHandle?: string | null;
    tosAcceptedAt?: string | null;
    tosVersion?: number | null;
    emailVerifiedAt?: string | null;
    avatarKey?: string | null;
    avatarVersion?: string | number | null;
    createdAt?: string;
    updatedAt?: string;
  },
  deps: RouteDeps,
) {
  const { stores, log, config } = deps;
  const avatarPath = buildAvatarUrl(currentUser);

  // GDPR dump is an open-ended, section-by-section accumulator over loosely
  // typed store rows; its shape is the export contract, not a domain type.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const exportData: any = {
    exportDate: new Date().toISOString(),
    exportVersion: '1.2',
    user: {
      id: currentUser.id,
      username: currentUser.username,
      // Art. 20 required fields — personal identifiers
      email: currentUser.email ?? null,
      displayName: currentUser.displayName ?? null,
      dateOfBirth: currentUser.dateOfBirth ?? null,
      // Payment handles — user-authored, exported as-is (never tokenized)
      paymentHandles: {
        venmoHandle: currentUser.venmoHandle ?? null,
        cashappCashtag: currentUser.cashappCashtag ?? null,
        paypalHandle: currentUser.paypalHandle ?? null,
      },
      createdAt: currentUser.createdAt,
      updatedAt: currentUser.updatedAt,
      tosAcceptedAt: currentUser.tosAcceptedAt,
      tosVersion: currentUser.tosVersion,
      // null while the email is not verified
      emailVerifiedAt: currentUser.emailVerifiedAt,
      // Absolute, because the file is read outside the app. Left out when there is no photo.
      ...(avatarPath && { avatarUrl: `${config.PUBLIC_ORIGIN}${avatarPath}` }),
    },
    profiles: [],
    deviceTokens: [],
  };

  // Sharing settings (063 public page, 075 last picks-link reset).
  try {
    const sharing = await stores.shareLinks.getStatus(userId);
    if (!sharing) throw new Error('user not found');
    exportData.user.sharing = {
      publicSchedule: sharing.publicSchedule,
      sharePicksDiscord: sharing.sharePicksDiscord === true,
      // When and under which consent text the current Discord grant was made; null while it is off.
      sharePicksDiscordAt: sharing.sharePicksDiscordAt ?? null,
      sharePicksDiscordCopyVersion: sharing.sharePicksDiscordCopyVersion ?? null,
      linksResetAt: sharing.linksResetAt,
    };
  } catch (error) {
    log.warn('gdpr-export:partial-failure', { section: 'sharing', userId, error: (error as Error).message });
    // null, not false: a failed read must not tell the user their consent is off when it may be on.
    exportData.user.sharing = null;
  }

  // getByUserId has no picks, notes or reminders. getByIds has them, but in no fixed order.
  const profileIds: string[] = (await stores.profiles.getByUserId(userId)).map((p: { id: string }) => p.id);
  const fullProfiles = (await stores.profiles.getByIds(profileIds)) as (Record<string, unknown> & {
    id: string;
    festivalId: string;
  })[];
  const userProfiles = profileIds.flatMap((id) => fullProfiles.find((p) => p.id === id) ?? []);
  for (const profile of userProfiles) {
    exportData.profiles.push({
      id: profile.id,
      festivalId: profile.festivalId,
      name: profile.name,
      picks: profile.picks,
      notes: profile.notes,
      reminders: profile.reminders,
      interests: profile.interests || {},
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    });
  }

  // Get device tokens
  const tokens = (await stores.deviceTokens.listByUser(userId)) || [];
  exportData.deviceTokens = tokens.map((t: Record<string, unknown>) => ({
    id: t.id,
    platform: t.platform,
    deviceName: t.deviceName,
    createdAt: t.createdAt,
    lastUsedAt: t.lastUsedAt,
  }));

  // Get crew memberships
  try {
    const userCrews = await stores.crews.listByUser(userId);
    exportData.crews = (userCrews || []).map((c: Record<string, unknown>) => ({
      id: c.id,
      name: c.name,
      festivalId: c.festivalId,
      role: c.role,
      joinedAt: c.joinedAt,
    }));
  } catch (error) {
    log.warn('gdpr-export:partial-failure', { section: 'crews', userId, error: (error as Error).message });
    exportData.crews = [];
  }

  // Get active sessions (exclude token hashes)
  try {
    const sessions = await stores.sessions.listUserSessions(userId);
    exportData.sessions = sessions.map(
      (s: { createdAt: string | number; lastAccess: string | number; deviceLabel?: string | null }) => ({
        createdAt: new Date(s.createdAt).toISOString(),
        lastAccess: new Date(s.lastAccess).toISOString(),
        deviceLabel: s.deviceLabel ?? null,
      }),
    );
  } catch (error) {
    log.warn('gdpr-export:partial-failure', { section: 'sessions', userId, error: (error as Error).message });
    exportData.sessions = [];
  }

  // Get notification preferences (GDPR: include all personal data)
  exportData.notificationPreferences = await stores.notificationPrefs.get(userId);

  // Get topic subscriptions per festival (parallel instead of sequential)
  const results = await Promise.all(
    userProfiles.map(async (profile: { festivalId: string }) => {
      const subs = await stores.topicSubscriptions.getForUser(userId, profile.festivalId);
      return subs && Object.keys(subs).length > 0 ? { festivalId: profile.festivalId, subscriptions: subs } : null;
    }),
  );
  exportData.topicSubscriptions = results.filter(Boolean);

  // Linked Google, Apple and Discord accounts. Never the encrypted Apple token.
  try {
    const identities: Identity[] = await stores.identities.listByUser(userId);
    // subject is the provider's id for the user; for Discord it is the id the bot API keys picks on.
    exportData.identities = identities.map((i) => ({
      provider: i.provider,
      subject: i.subject,
      email: i.email,
      createdAt: i.createdAt,
      lastUsedAt: i.lastUsedAt,
    }));
  } catch (error) {
    log.warn('gdpr-export:partial-failure', { section: 'identities', userId, error: (error as Error).message });
    exportData.identities = [];
  }

  // Members this user blocked and reports this user sent. Reports about the user are never exported,
  // so the export cannot reveal who reported them.
  try {
    exportData.blocks = await stores.moderation.listBlocks(userId, 1000);
  } catch (error) {
    log.warn('gdpr-export:partial-failure', { section: 'blocks', userId, error: (error as Error).message });
    exportData.blocks = [];
  }
  try {
    exportData.reportsSent = await stores.moderation.listReportsSent(userId);
  } catch (error) {
    log.warn('gdpr-export:partial-failure', { section: 'reportsSent', userId, error: (error as Error).message });
    exportData.reportsSent = [];
  }

  // Get crew status snapshots the user has authored (M5 offline-sync snapshots),
  // with the stored status location: it persists and crewmates can see it.
  try {
    const statuses = await stores.crewStatus.listByUser(userId);
    exportData.crewStatuses = (statuses || []).map((s: Record<string, unknown>) => ({
      crewId: s.crew_id,
      status: s.status ?? null,
      targetMeetingPointId: s.target_meeting_point_id ?? null,
      etaMinutes: s.eta_minutes ?? null,
      note: s.note ?? null,
      latitude: s.latitude ?? null,
      longitude: s.longitude ?? null,
      locationCapturedAt: isoOrNull(s.location_captured_at),
      updatedAt: s.updated_at ? new Date(s.updated_at as string).toISOString() : null,
    }));
  } catch (error) {
    log.warn('gdpr-export:partial-failure', { section: 'crewStatuses', userId, error: (error as Error).message });
    exportData.crewStatuses = [];
  }

  Object.assign(exportData, await collectAuthoredRecords(stores.pool, userId, log));

  return exportData;
}
