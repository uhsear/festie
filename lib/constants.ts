// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Shared constants — prevents enum duplication across modules (#57)
 * Used by both server.js (Sets) and lib/schemas.js (Zod enums)
 */
import { REMINDER_LEAD_MINUTES } from '../packages/shared/src/utils/reminderDelivery';

// Version of the Terms of Service a new account accepts, stored in users.tos_version.
// Bump it in the same change that edits public/terms.html.
export const TOS_VERSION = 1;

export const ALLOWED_PICK_PRIORITIES = new Set(['must', 'want-to-see', 'maybe']);
export const PICK_PRIORITY_VALUES = ['must', 'want-to-see', 'maybe'] as const;

export const ALLOWED_REMINDER_MINUTES = new Set<number>(REMINDER_LEAD_MINUTES);
export const REMINDER_MINUTE_VALUES = REMINDER_LEAD_MINUTES;

export const ALLOWED_AVATAR_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export const ALLOWED_LINK_PLATFORMS = ['spotify', 'soundcloud', 'instagram', 'twitter', 'tiktok', 'facebook', 'website', 'youtube', 'apple_music'] as const;

export const MEETING_POINT_TYPES = ['pre-show', 'during', 'post-show', 'post-event', 'emergency', 'general'] as const;
export const MAX_MEETING_POINTS_PER_CREW = 20;

// Limits the clients also show before submit.
export {
  DEFAULT_CREW_MAX_MEMBERS,
  MAX_ARTISTS_PER_SET,
  MAX_CREWS_PER_FESTIVAL,
  MAX_OPEN_POLLS_PER_CREW,
} from '../packages/shared/src/constants/config.js';

// Co-pick privacy floor: a "people who picked this also picked" pair is shown
// only when at least this many distinct, non-deleted users picked both sets.
export const CO_PICK_MIN_USERS = 20;
