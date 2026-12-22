// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

// Festival profile creation shared by POST /profiles and POST /crews/join, so
// both apply the same orphan-claim and per-festival profile-cap rules. Joining a
// crew creates the profile in the crew's festival on the server, which serves
// web, mobile and offline replays from one place.

import { ErrorCodes } from './response.js';

type EnsureFestivalProfileResult =
  | { profile: any; user: any; error?: undefined }
  | { error: 'limit' }
  | { error: 'user-missing' }
  | { error: 'festival-unavailable' };

/** The reply when a crew create, reform or join cannot get a profile. POST /profiles words 'limit' differently. */
export function profileRefusal(error: NonNullable<EnsureFestivalProfileResult['error']>): {
  status: number;
  code: string;
  message: string;
} {
  switch (error) {
    case 'festival-unavailable':
      return { status: 404, code: ErrorCodes.NOT_FOUND, message: 'Festival not found' };
    case 'limit':
      return {
        status: 400,
        code: ErrorCodes.MAX_LIMIT_REACHED,
        message: 'This festival has reached its member limit on Festie.',
      };
    case 'user-missing':
      return { status: 404, code: ErrorCodes.NOT_FOUND, message: 'User not found' };
  }
}

export async function ensureFestivalProfile(
  deps: any,
  reqUser: { userId: string; username: string },
  festivalId: string,
): Promise<EnsureFestivalProfileResult> {
  const { config, log, getUserFestivalProfile, getUserById, getProfiles, createOpaqueId, emitter, stores } = deps;

  // A missing, deleted or draft festival reads as missing. Runs before the
  // existing-profile early return, so a profile left in a draft cannot be reused.
  const festivalRow = await stores.pool.query(
    'SELECT 1 FROM festivals WHERE id = $1 AND deleted_at IS NULL AND published_at IS NOT NULL',
    [festivalId],
  );
  if (festivalRow.rows.length === 0) return { error: 'festival-unavailable' };

  // Check if user already has profile for this festival
  let profile = await getUserFestivalProfile(reqUser.userId, festivalId);
  if (profile) {
    const user = await getUserById(profile.userId);
    if (!user) return { error: 'user-missing' };
    // No profileCreated: the profile already existed, so nothing appeared.
    return { profile, user };
  }

  // Try to claim orphan profile matching username
  profile = await stores.profiles.claimOrphan(festivalId, reqUser.userId, reqUser.username);
  if (profile) {
    const user = await getUserById(profile.userId);
    if (!user) return { error: 'user-missing' };
    await emitter.profileCreated({ festivalId, profile, user });
    return { profile, user };
  }

  // Check max profiles per festival — use countByFestival if available, else fallback
  const festivalProfileCount = stores.profiles.countByFestival
    ? await stores.profiles.countByFestival(festivalId)
    : (await getProfiles()).filter((p: any) => p.festivalId === festivalId).length;
  if (festivalProfileCount >= config.MAX_PROFILES_PER_FESTIVAL) {
    return { error: 'limit' };
  }

  // Create new profile
  try {
    profile = await stores.profiles.create({
      id: createOpaqueId('prof'),
      festivalId,
      userId: reqUser.userId,
      name: reqUser.username,
      picks: {},
      notes: {},
      reminders: {},
      createdAt: new Date().toISOString(),
    });
  } catch (error: any) {
    if (error?.code !== '23505') throw error;
    // A concurrent request created this user's profile first (unique user+festival
    // index). Reuse it; the winner already announced it.
    const existing = await getUserFestivalProfile(reqUser.userId, festivalId);
    if (!existing) throw error;
    const existingUser = await getUserById(existing.userId);
    if (!existingUser) return { error: 'user-missing' };
    return { profile: existing, user: existingUser };
  }

  const user = await getUserById(profile.userId);
  if (!user) return { error: 'user-missing' };
  log.info('profile:created', { profileId: profile.id, festivalId, userId: reqUser.userId, username: reqUser.username });
  await emitter.profileCreated({ festivalId, profile, user });
  return { profile, user };
}
