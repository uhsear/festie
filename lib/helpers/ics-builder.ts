// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Server entry to the shared ICS (RFC 5545) builder, for the subscribable
 * calendar feed and the invite "save for later" file.
 */

import { buildPicksIcsEvents } from '../../packages/shared/src/utils/ics';

export { addDaysCompact, buildVCalendar } from '../../packages/shared/src/utils/ics';

/** Flatten a festival's days and turn a profile's picks into event descriptors for `buildVCalendar`. */
export function buildIcsEventsFromPicks(festival: any, profile: any, origin: string): any[] {
  return buildPicksIcsEvents({
    festival,
    sets: (festival.days || []).flatMap((day: any) => (day.sets || []).map((s: any) => ({ ...s, date: day.date }))),
    stages: festival.stages || [],
    picks: profile.picks || {},
    notes: profile.notes || {},
    reminders: profile.reminders || {},
    mustSeeLead: profile.mustSeeLead,
    origin,
  }).events;
}
