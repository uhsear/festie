// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { ensureFestivalProfile } from '../lib/festival-profile.js';
import { coverLineup } from '../lib/lineup.js';
import { REMINDER_MINUTE_VALUES } from '../lib/constants.js';
import { hashSessionToken } from '../lib/crypto-auth';
import type { RouteDeps } from '../lib/types';

// Id sets derived from a festival's lineup, kept per festival object. The festival cache hands out a new
// object after every rebuild or invalidation, so an edited lineup never reads a stale entry.
const idSetsByFestival = new WeakMap<object, { validSetIds: Set<string>; lineupIds: Set<string> }>();
const NO_IDS = { validSetIds: new Set<string>(), lineupIds: new Set<string>() };

function festivalIdSets(festival: any) {
  if (!festival) return NO_IDS;
  let ids = idSetsByFestival.get(festival);
  if (!ids) {
    ids = {
      validSetIds: new Set((festival.days || []).flatMap((day: any) => (day.sets || []).map((set: any) => set.id))),
      lineupIds: new Set((festival.lineup || []).map((entry: any) => entry.id)),
    };
    idSetsByFestival.set(festival, ids);
  }
  return ids;
}

const MAX_ENTRIES = 200;

// Split { setId: value | null } into the entries to set and the ids to remove. Every key runs through the
// same checks and cap as a full map; a removal rides through as a placeholder value.
function splitDeltas(
  requested: Record<string, any>,
  placeholder: unknown,
  normalize: (input: any) => { error?: string; value?: any },
): { error?: string; value?: any } {
  const { error, value } = normalize(
    Object.fromEntries(Object.entries(requested).map(([setId, entry]) => [setId, entry ?? placeholder])),
  );
  if (error) return { error };
  return {
    value: {
      set: Object.fromEntries(Object.entries(value).filter(([setId]) => requested[setId] !== null)),
      remove: Object.keys(value).filter((setId) => requested[setId] === null),
    },
  };
}

// `crew:<setId>` keys are dropped: the notes table takes only real set ids, so they could never be stored.
const withoutCrewNotes = (notes: Record<string, any>) =>
  Object.fromEntries(Object.entries(notes).filter(([key]) => !key.startsWith('crew:')));

export default function createProfilesRoutes(deps: RouteDeps) {
  const {
    express, log,
    userAuth, adminAuth, setNoStore,
    sanitizeIdentifier, getFestivalById, getUserById,
    normalizePickPayload, normalizeNotePayload, normalizeReminderPayload,
    serializeProfileForViewer, serializeOwnProfile,
    _buildAvatarUrl,
    sendSuccess, sendError, ErrorCodes,
    rateLimit,
    removeProfileSockets,
    io, emitter,
    schemas, validate, validateParams, validateQuery,
    stores,
  } = deps;

  const router = express.Router();

  // Only the viewer and the people who share a crew with them on this festival are
  // listed. Everyone else stays out of the response (no attendee directory); they
  // reach the viewer only as anonymous per-set counts in meta.pickCounts. The socket events
  // presence:update and profile:created follow the same crew-only rule.
  async function loadVisibleUserIds(userId: string, festivalId: string): Promise<Set<string>> {
    const matesByUser = await stores.crews.listCrewmateIds([userId], festivalId);
    return new Set<string>([userId, ...(matesByUser.get(userId) ?? [])]);
  }

  router.get('/:festivalId', userAuth, validateParams(schemas.festivalIdParams), validateQuery(schemas.paginationQuery), async (req: any, res: any) => {
    try {
      setNoStore(res);
      const festivalId = req.validatedParams.festivalId;
      const festival = await getFestivalById(festivalId);
      if (!festival) return sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);
      const { getUserFestivalProfile } = deps;
      // The viewer's own profile and the crew lookup read different tables, so they run together.
      const [ownProfile, visibleUserIds] = await Promise.all([
        getUserFestivalProfile(req.user.userId, festivalId),
        loadVisibleUserIds(req.user.userId, festivalId),
      ]);
      if (!ownProfile) {
        // Not joined is not an error: an empty list keeps the client console quiet.
        return sendSuccess(res, [], { pickCounts: {} });
      }
      // listPicksByFestival leaves out notes and reminders, so the viewer's own row
      // comes from ownProfile. A row missing from the list (a delete race) stays missing.
      const paginated = Boolean(req.query.cursor || req.query.limit);
      const visibleIds = [...visibleUserIds];
      // The counts query does not depend on the list, so both run together. It covers every other attendee.
      const [listed, pickCounts] = await Promise.all([
        // The paged read slices in SQL, so a large festival costs one page of rows, not all of them.
        paginated
          ? stores.profiles.listPicksPageByFestival(festivalId, { ...req.validatedQuery, userIds: visibleIds })
          : stores.profiles.listPicksByFestival(festivalId, visibleIds),
        stores.profiles.pickCountsByFestival(festivalId, req.user.userId),
      ]);
      const page = Array.isArray(listed) ? null : listed;
      const visibleProfiles = (Array.isArray(listed) ? listed : listed.profiles)
        .map((profile: any) => (profile.id === ownProfile.id ? ownProfile : profile))
        .filter((p: any) => visibleUserIds.has(p.userId));
      const userIds = [...new Set(visibleProfiles.map((p: any) => p.userId).filter(Boolean))];
      const usersById = await stores.users.getAvatarsByIds(userIds);
      const profiles = visibleProfiles.map((profile: any) =>
        serializeProfileForViewer(profile, req.user.userId, usersById.get(profile.userId)),
      );
      return sendSuccess(res, profiles, page ? { pagination: page.pagination, pickCounts } : { pickCounts });
    } catch (error: any) {
      log.error('profile load failed', { error: error.message, festivalId: req.validatedParams?.festivalId });
      return sendError(res, 500, 'Failed to load profiles', ErrorCodes.INTERNAL_ERROR);
    }
  });

  router.post('/', userAuth, rateLimit(10, 'profile-join'), validate(schemas.joinFestival), async (req: any, res: any) => {
    try {
      const festivalId = sanitizeIdentifier(req.validatedBody?.festivalId, 100);
      if (!festivalId) return sendError(res, 400, 'Festival ID required', ErrorCodes.MISSING_FIELD);
      const festival = await getFestivalById(festivalId);
      // A draft (no publishedAt) cannot be joined; it reads as missing, like the public detail route.
      if (!festival?.publishedAt) return sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);

      const result = await ensureFestivalProfile(deps, req.user, festivalId);
      if (result.error === 'festival-unavailable') return sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);
      if (result.error === 'limit') {
        return sendError(res, 400, 'Maximum profiles reached', ErrorCodes.MAX_LIMIT_REACHED);
      }
      if (result.error === 'user-missing') return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);
      return sendSuccess(res, serializeOwnProfile(result.profile, result.user));
    } catch (error: any) {
      log.error('profile create failed', { error: error.message });
      return sendError(res, 500, 'Failed to create/join profile', ErrorCodes.INTERNAL_ERROR);
    }
  });

  async function sendVersionConflict(res: any, current: any) {
    const user = (await getUserById(current.userId)) || null;
    return sendError(res, 409, 'Profile was modified since your last fetch', ErrorCodes.VERSION_MISMATCH, {
      current: serializeOwnProfile(current, user),
    });
  }

  // A phone that schedules a festival's reminders itself gets no push for them, so it would miss one added elsewhere.
  // True when the user's other phones must reload to schedule it.
  async function resumeReminderPushes(req: any, before: any, after: any): Promise<boolean> {
    const reminderAdded = Object.entries(after.reminders || {}).some(([id, lead]) => before.reminders?.[id] !== lead);
    const mustAdded = Object.entries(after.picks || {}).some(([id, pick]) => pick === 'must' && before.picks?.[id] !== 'must');
    if (!reminderAdded && !mustAdded) return false;
    try {
      const phones = await stores.deviceTokens?.clearLocalReminders({
        userId: after.userId,
        festivalId: after.festivalId,
        writer: hashSessionToken(req.userToken),
        mustOnly: !reminderAdded,
      });
      return phones === true;
    } catch (error: any) {
      // The profile is saved, so the request must not fail.
      log.error('reminder push resume failed', { error: error.message, profileId: after.id });
      return false;
    }
  }

  // PUT and PATCH both accept partial payloads. `picks`, `notes` and `reminders` replace the whole map
  // (old app builds still send it); `pickDeltas`, `noteDeltas` and `reminderDeltas` change only the sets
  // they name, so a replayed offline write cannot clobber entries it never saw. A client that wants
  // conflict detection sends If-Match.
  async function updateProfile(req: any, res: any) {
    try {
      setNoStore(res);
      const profileId = req.validatedParams.id;
      let nextPicks;
      if (req.validatedBody?.picks !== undefined) {
        const normalized = normalizePickPayload(req.validatedBody.picks);
        if (normalized.error) return sendError(res, 400, normalized.error, ErrorCodes.INVALID_INPUT);
        nextPicks = normalized.value;
      }

      let pickDeltas;
      if (req.validatedBody?.pickDeltas !== undefined) {
        const split = splitDeltas(req.validatedBody.pickDeltas, 'maybe', normalizePickPayload);
        if (split.error) return sendError(res, 400, split.error, ErrorCodes.INVALID_INPUT);
        pickDeltas = split.value;
      }

      let noteDeltas;
      if (req.validatedBody?.noteDeltas !== undefined) {
        const split = splitDeltas(withoutCrewNotes(req.validatedBody.noteDeltas), '', normalizeNotePayload);
        if (split.error) return sendError(res, 400, split.error, ErrorCodes.INVALID_INPUT);
        noteDeltas = split.value;
      }
      // Stored notes went through this normalizer, so the texts they are compared with must too.
      const cleanNote = (text: string) => normalizeNotePayload({ note: text }).value?.note ?? '';
      const noteBases = Object.fromEntries(
        Object.entries((req.validatedBody?.noteBases ?? {}) as Record<string, string[]>).map(([setId, texts]) => [setId, texts.map(cleanNote)]),
      );

      let reminderDeltas;
      if (req.validatedBody?.reminderDeltas !== undefined) {
        const split = splitDeltas(req.validatedBody.reminderDeltas, REMINDER_MINUTE_VALUES[0], normalizeReminderPayload);
        if (split.error) return sendError(res, 400, split.error, ErrorCodes.INVALID_INPUT);
        reminderDeltas = split.value;
      }

      let nextNotes;
      if (req.validatedBody?.notes !== undefined) {
        const normalized = normalizeNotePayload(withoutCrewNotes(req.validatedBody.notes));
        if (normalized.error) return sendError(res, 400, normalized.error, ErrorCodes.INVALID_INPUT);
        nextNotes = normalized.value;
        // Validate notes size limits
        if (Object.keys(nextNotes).length > MAX_ENTRIES) {
          return sendError(res, 400, `Maximum ${MAX_ENTRIES} notes per profile`, ErrorCodes.INVALID_INPUT);
        }
        for (const [setId, noteText] of Object.entries(nextNotes)) {
          if (typeof noteText === 'string' && noteText.length > 1000) {
            return sendError(res, 400, `Note text exceeds 1000 character limit for set ${setId}`, ErrorCodes.INVALID_INPUT);
          }
        }
      }

      let nextReminders;
      if (req.validatedBody?.reminders !== undefined) {
        const normalized = normalizeReminderPayload(req.validatedBody.reminders);
        if (normalized.error) return sendError(res, 400, normalized.error, ErrorCodes.INVALID_INPUT);
        nextReminders = normalized.value;
        // Validate reminders size limits
        if (Object.keys(nextReminders).length > MAX_ENTRIES) {
          return sendError(res, 400, `Maximum ${MAX_ENTRIES} reminders per profile`, ErrorCodes.INVALID_INPUT);
        }
        for (const [setId, reminderValue] of Object.entries(nextReminders)) {
          if (typeof reminderValue !== 'number' || reminderValue < 1) {
            return sendError(res, 400, `Reminder for set ${setId} must be a positive integer`, ErrorCodes.INVALID_INPUT);
          }
        }
      }

      // Optional optimistic concurrency: If-Match header contains expected updatedAt
      const ifMatch = req.headers['if-match'];

      // Fetch profile and festival data
      const currentProfile = await stores.profiles.getById(profileId);
      if (!currentProfile) return sendError(res, 404, 'Profile not found', ErrorCodes.NOT_FOUND);
      if (currentProfile.userId !== req.user.userId) {
        return sendError(res, 403, 'Not your profile', ErrorCodes.FORBIDDEN);
      }
      // Conflict detection: reject if client's version doesn't match
      // This early check only saves work; the store repeats it under the row lock.
      if (ifMatch && currentProfile.updatedAt && ifMatch !== `"${currentProfile.updatedAt}"`) {
        return sendVersionConflict(res, currentProfile);
      }

      const festival = await getFestivalById(currentProfile.festivalId);
      const { validSetIds, lineupIds } = festivalIdSets(festival);

      // Validate set references
      if (nextPicks !== undefined && Object.keys(nextPicks).some((setId) => !validSetIds.has(setId))) {
        return sendError(res, 400, 'Pick references an unknown set', ErrorCodes.INVALID_INPUT);
      }
      // Removals skip this check: clearing a pick for a set that left the lineup is a harmless no-op.
      const unknownSetIds = Object.keys(pickDeltas?.set ?? {}).filter((setId) => !validSetIds.has(setId));
      if (unknownSetIds.length > 0) {
        // The client resends the other picks without these ids.
        return sendError(res, 400, 'Pick references an unknown set', ErrorCodes.INVALID_INPUT, { unknownSetIds });
      }
      const onlyKnownSets = (map: Record<string, any>) =>
        Object.fromEntries(Object.entries(map).filter(([setId]) => validSetIds.has(setId)));
      // A whole map from an offline device can still hold a note for a removed set. Drop it, or the live notes are lost too.
      if (nextNotes !== undefined) {
        const knownNotes = onlyKnownSets(nextNotes);
        if (Object.keys(nextNotes).length > 0 && Object.keys(knownNotes).length === 0) {
          return sendError(res, 400, 'Note references an unknown set', ErrorCodes.INVALID_INPUT);
        }
        nextNotes = knownNotes;
      }
      // Like picks: a removal passes, and the 400 puts a replayed note in the client's failed list with its text.
      if (noteDeltas && Object.keys(noteDeltas.set).some((setId) => !validSetIds.has(setId))) {
        return sendError(res, 400, 'Note references an unknown set', ErrorCodes.INVALID_INPUT);
      }
      // Drop reminders for sets removed from the lineup; rejecting would make every later save fail.
      if (nextReminders !== undefined) nextReminders = onlyKnownSets(nextReminders);
      if (reminderDeltas) reminderDeltas.set = onlyKnownSets(reminderDeltas.set);

      // Interest marks are deltas. Ids outside the festival's lineup are dropped, like reminders: a lineup
      // entry that was removed must not break every later save.
      const interestIds = (ids: string[] | undefined) =>
        ids === undefined ? undefined : [...new Set(ids)].filter((id) => lineupIds.has(id));
      const interestAdd = interestIds(req.validatedBody?.interestAdd);
      const interestRemove = interestIds(req.validatedBody?.interestRemove);
      const rawPriority: Record<string, string> | undefined = req.validatedBody?.interestPriority;
      const interestPriority =
        rawPriority === undefined
          ? undefined
          : Object.fromEntries(Object.entries(rawPriority).filter(([id]) => lineupIds.has(id)));

      // Build update fields
      const updateFields: any = {};
      if (nextPicks !== undefined) updateFields.picks = nextPicks;
      if (pickDeltas) updateFields.pickDeltas = pickDeltas;
      if (nextPicks !== undefined && req.validatedBody?.pickRemove) updateFields.pickRemove = req.validatedBody.pickRemove;
      if (nextNotes !== undefined) updateFields.notes = nextNotes;
      if (noteDeltas) Object.assign(updateFields, { noteDeltas, noteBases });
      if (nextReminders !== undefined) updateFields.reminders = nextReminders;
      if (reminderDeltas) updateFields.reminderDeltas = reminderDeltas;
      if (interestAdd !== undefined) updateFields.interestAdd = interestAdd;
      if (interestRemove !== undefined) updateFields.interestRemove = interestRemove;
      if (interestPriority !== undefined) updateFields.interestPriority = interestPriority;

      // Update profile
      const profile = await stores.profiles.update(profileId, updateFields, {
        expectedEtag: ifMatch || undefined,
        maxPicks: deps.config?.MAX_PICKS,
        maxNotes: Math.min(MAX_ENTRIES, deps.config?.MAX_NOTES ?? MAX_ENTRIES),
        maxReminders: Math.min(MAX_ENTRIES, deps.config?.MAX_REMINDERS ?? MAX_ENTRIES),
      });
      if (!profile) return sendError(res, 500, 'Failed to update profile', ErrorCodes.INTERNAL_ERROR);
      // Before the event below makes the other phones reload, or their new report would be cleared.
      const reloadPhones = await resumeReminderPushes(req, currentProfile, profile);

      log.info('profile:updated', { profileId, userId: req.user.userId, fields: Object.keys(updateFields) });
      const user = await getUserById(profile.userId);
      emitter.profileUpdated({
        profile,
        user,
        // A whole-map write (old app builds) rides as the full map; a delta or pick-free write can ride as a delta.
        pickChange: nextPicks !== undefined ? undefined : (pickDeltas ?? { set: {}, remove: [] }),
        prevUpdatedAt: currentProfile.updatedAt,
        changedFields: {
          picks: nextPicks !== undefined || pickDeltas !== undefined,
          notes: nextNotes !== undefined || noteDeltas !== undefined,
          // Reminders never travel in the event either, and this flag makes the author's devices reload.
          interests: reloadPhones || interestAdd !== undefined || interestRemove !== undefined || interestPriority !== undefined,
        },
      });

      // Set ETag for optimistic concurrency on subsequent updates
      if (profile.updatedAt) res.setHeader('ETag', `"${profile.updatedAt}"`);
      sendSuccess(res, serializeOwnProfile(profile, user));
      // A mark on an act that sets already cover converts at once, after the response.
      const marked = [...(interestAdd ?? []), ...Object.keys(interestPriority ?? {})];
      if (marked.length && festival) {
        const cover = coverLineup(festival.lineup, festival.days || [], festival.b2bSeparator || 'b2b');
        // Nothing to convert when every scheduled act the writer added is already converted.
        const needsConversion = marked.some((id) => cover[id]?.state === 'scheduled' && profile.interests?.[id]?.state !== 'converted');
        if (needsConversion) await deps.interestConversion?.convert(festival.id);
      }
      return;
    } catch (error: any) {
      if (error.code === 'VERSION_MISMATCH') return sendVersionConflict(res, error.current);
      if (error.code === 'TOO_MANY_PICKS') return sendError(res, 400, 'Too many picks', ErrorCodes.INVALID_INPUT);
      if (error.code === 'NOTE_TOO_LONG') return sendError(res, 409, error.message, ErrorCodes.NOTE_TOO_LONG);
      if (error.code === 'TOO_MANY_ENTRIES') return sendError(res, 400, error.message, ErrorCodes.INVALID_INPUT);
      log.error('profile update failed', { error: error.message, profileId: req.validatedParams?.id });
      return sendError(res, 500, 'Failed to update profile', ErrorCodes.INTERNAL_ERROR);
    }
  }
  // Support both PUT and PATCH for compatibility with different HTTP clients. Both treat payloads as partial updates (merge semantics).
  router.put('/:id', userAuth, rateLimit(30, 'profile-update'), validateParams(schemas.profileIdParams), validate(schemas.profileUpdate), updateProfile);
  router.patch('/:id', userAuth, rateLimit(30, 'profile-update'), validateParams(schemas.profileIdParams), validate(schemas.profileUpdate), updateProfile);

  router.delete('/:id', adminAuth, rateLimit(5, 'profile-delete'), validateParams(schemas.profileIdParams), async (req: any, res: any) => {
    try {
      const profile = await stores.profiles.delete(req.validatedParams.id);

      if (!profile) return sendError(res, 404, 'Profile not found', ErrorCodes.NOT_FOUND);
      log.info('profile:deleted', { profileId: profile.id, festivalId: profile.festivalId, userId: profile.userId });
      await removeProfileSockets(profile, io);
      emitter.profileDeleted({ festivalId: profile.festivalId, profileId: profile.id });
      return sendSuccess(res, { success: true });
    } catch (error: any) {
      log.error('profile delete failed', { error: error.message, profileId: req.validatedParams?.id });
      return sendError(res, 500, 'Failed to delete profile', ErrorCodes.INTERNAL_ERROR);
    }
  });

  return router;
}
