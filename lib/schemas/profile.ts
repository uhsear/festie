// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { z } from 'zod';
import { PICK_PRIORITY_VALUES, REMINDER_MINUTE_VALUES } from '../constants';
import { identifier, shortText } from './primitives';

// ════════════════════════════════════════════════════════════════════════════════
// Profile & Festival Participation Schemas
// ════════════════════════════════════════════════════════════════════════════════

const pickValue = z.enum(PICK_PRIORITY_VALUES);
const picksMap = z.record(z.string().max(100), pickValue).optional();
// A delta changes only the sets it names: a value sets the entry, null removes it.
// Sets the delta leaves out keep whatever the server holds, so a replayed offline
// write cannot erase entries that arrived after the device last synced.
const deltasMap = <T extends z.ZodType>(field: string, value: T) =>
  z
    .record(z.string().max(100), value.nullable())
    .refine((d) => Object.keys(d).length > 0, { message: `${field} needs at least one set` })
    .optional();
const notesMap = z.record(z.string().max(100), shortText).optional();
export const allowedReminderMinutes = z.union(
  REMINDER_MINUTE_VALUES.map((m) => z.literal(m)) as [z.ZodLiteral<number>, ...z.ZodLiteral<number>[]],
);
const remindersMap = z.record(z.string().max(100), allowedReminderMinutes).optional();

export const profileUpdateSchema = z
  .object({
    picks: picksMap,
    pickDeltas: deltasMap('pickDeltas', pickValue),
    notes: notesMap,
    noteDeltas: deltasMap('noteDeltas', shortText),
    // Per set in noteDeltas: the texts the note was typed over. The server keeps a stored note that is none of
    // them beside the new text. Left out (older app builds), the new text replaces the stored one.
    noteBases: z.record(z.string().max(100), z.array(shortText).max(20)).optional(),
    reminders: remindersMap,
    reminderDeltas: deltasMap('reminderDeltas', allowedReminderMinutes),
    // Set ids the user cleared in this full-map write. They end the server's 72-hour guard on converted picks.
    pickRemove: z.array(z.string().max(100)).max(200).optional(),
    // Interest marks travel as deltas, never as a whole map, so two devices cannot erase each other's marks.
    interestAdd: z.array(identifier).max(50).optional(),
    interestRemove: z.array(identifier).max(50).optional(),
    // The priority the act's picks get when it converts. An id with no mark gets an open mark.
    interestPriority: z
      .record(identifier, pickValue)
      .refine((d) => Object.keys(d).length > 0 && Object.keys(d).length <= 50, {
        message: 'interestPriority needs 1 to 50 acts',
      })
      .optional(),
  })
  .refine((d) => Object.keys(d).some((k) => (d as Record<string, unknown>)[k] !== undefined), {
    message: 'At least one field required',
  })
  .refine((d) => d.picks === undefined || d.pickDeltas === undefined, {
    message: 'Send either picks or pickDeltas, not both',
    path: ['pickDeltas'],
  })
  .refine((d) => d.notes === undefined || d.noteDeltas === undefined, {
    message: 'Send either notes or noteDeltas, not both',
    path: ['noteDeltas'],
  })
  .refine((d) => d.noteBases === undefined || d.noteDeltas !== undefined, {
    message: 'noteBases needs noteDeltas',
    path: ['noteBases'],
  })
  .refine((d) => d.reminders === undefined || d.reminderDeltas === undefined, {
    message: 'Send either reminders or reminderDeltas, not both',
    path: ['reminderDeltas'],
  });

export const joinFestivalSchema = z.object({
  festivalId: identifier,
});
