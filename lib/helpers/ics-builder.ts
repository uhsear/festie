// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { FESTIVAL_DAY_START_HOUR, zonedWallTimeToMs } from '../time-zone.js';

/**
 * Shared ICS (RFC 5545) calendar generation utilities.
 * Used by both the one-off export route and the subscribable calendar feed.
 */

/**
 * Escape a value for use in an ICS property (RFC 5545 TEXT escaping).
 */
function escIcs(v: any) {
  return String(v || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '');
}

/**
 * Validate a time string in HH:MM format. Returns the string if valid, null otherwise.
 */
function validateIcsTime(t: any) {
  if (!/^\d{2}:\d{2}$/.test(t)) return null;
  const [hh, mm] = t.split(':').map(Number);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return t;
}

/**
 * Fold a content line per RFC 5545 (max 75 octets per line).
 */
function foldIcsLine(line: any) {
  let folded = '';
  let octets = 0;
  let limit = 75;
  for (const ch of line) {
    const cp = ch.codePointAt(0) ;
    const size = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    if (octets + size > limit) {
      folded += '\r\n ';
      octets = 0;
      limit = 74;
    }
    folded += ch;
    octets += size;
  }
  return folded;
}

/**
 * Build a single VEVENT block from an event descriptor.
 */
// Mirrors formatReminderLead in packages/shared (tests/ics-parity.test.ts guards drift).
function alarmLead(minutes: number): string {
  if (minutes === 60) return '1 hour';
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

function buildVEvent({ uid, summary, dtstart, dtend, location, description, dtstamp, sequence, allDay, alarmMinutes }: any) {
  const stamp = dtstamp || new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VEVENT',
    `DTSTAMP:${stamp}`,
    allDay ? `DTSTART;VALUE=DATE:${dtstart}` : `DTSTART:${dtstart}`,
    allDay ? `DTEND;VALUE=DATE:${dtend}` : `DTEND:${dtend}`,
    foldIcsLine(`SUMMARY:${escIcs(summary)}`),
  ];
  if (location) lines.push(foldIcsLine(`LOCATION:${escIcs(location)}`));
  if (description) lines.push(foldIcsLine(`DESCRIPTION:${escIcs(description)}`));
  lines.push(`UID:${uid}`);
  lines.push('STATUS:CONFIRMED');
  if (alarmMinutes && alarmMinutes > 0) {
    lines.push(
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      foldIcsLine(`DESCRIPTION:${escIcs(`${summary} starts in ${alarmLead(alarmMinutes)}`)}`),
      `TRIGGER:-PT${alarmMinutes}M`,
      'END:VALARM',
    );
  }
  if (sequence !== undefined) lines.push(`SEQUENCE:${sequence}`);
  lines.push('END:VEVENT');
  return lines;
}

/**
 * Build a complete VCALENDAR string from an array of event descriptors.
 */
export function buildVCalendar(events: any, { calendarName, prodId, extraHeaders }: any = {}) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${prodId || '-//Festie//EN'}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    foldIcsLine(`X-WR-CALNAME:${escIcs(calendarName)}`),
  ];

  if (extraHeaders) {
    for (const header of extraHeaders) lines.push(header);
  }

  for (const event of events) {
    const veventLines = buildVEvent(event);
    for (const line of veventLines) lines.push(line);
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

// The backend cannot import @festie/shared; tests/ics-parity.test.ts guards drift.
const PRIORITY_LABELS: Record<string, string> = { must: 'Must See', 'want-to-see': 'Want to See', maybe: 'Maybe' };
const DEFAULT_SET_MINUTES = 60;

/** `YYYY-MM-DD` plus `days`, as `YYYYMMDD` (UTC math, so no DST drift). */
export function addDaysCompact(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

/** `YYYYMMDD` + `HHMM` wall time as an ICS date-time: UTC `Z` in `timeZone`, floating when the zone is absent or unknown. */
function icsDateTime(date: string, hhmm: string, timeZone?: string | null): string {
  const floating = `${date}T${hhmm}00`;
  if (!timeZone) return floating;
  const ms = zonedWallTimeToMs(
    Number(date.slice(0, 4)),
    Number(date.slice(4, 6)),
    Number(date.slice(6, 8)),
    Number(hhmm.slice(0, 2)),
    Number(hhmm.slice(2, 4)),
    timeZone,
  );
  if (!Number.isFinite(ms)) return floating;
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** Same fallback as setArtistLabel in packages/shared/src/utils/ics.ts: a b2b set may carry no flat `artist`. */
function setArtistLabel(set: any): string {
  if (set.artist) return set.artist;
  const names = (set.artists || []).map((a: any) => a.name).filter(Boolean);
  return names.length ? names.join(' b2b ') : 'Set';
}

/**
 * Transform a festival + profile into an array of ICS event descriptors
 * suitable for `buildVCalendar`. Shared by the one-off export route and the
 * subscribable calendar-sync feed.
 */
export function buildIcsEventsFromPicks(festival: any, profile: any, origin: string) {
  const picks = profile.picks || {};
  const notes = profile.notes || {};
  const sets = (festival.days || []).flatMap((day: any) =>
    (day.sets || []).filter((s: any) => picks[s.id]).map((s: any) => ({ ...s, date: day.date, dayLabel: day.label }))
  );
  const stageMap = new Map<string, any>((festival.stages || []).map((s: any) => [s.id, s]));

  const reminders = profile.reminders || {};

  const events: any[] = [];
  for (const set of sets) {
    if (!set.date || !/^\d{4}-\d{2}-\d{2}$/.test(set.date)) continue;

    const stage = stageMap.get(set.stageId);
    const dateStr = set.date.replace(/-/g, '');
    const priority = picks[set.id] || '';
    const note = notes[set.id] || '';
    const description = [[festival.name, priority && (PRIORITY_LABELS[priority] ?? priority)].filter(Boolean).join(' · '), note, `https://${origin}/set/${set.id}`]
      .filter(Boolean)
      .join('\n');
    const base = {
      uid: `${set.id}-${festival.id}@${origin}`,
      location: stage ? stage.name + (festival.location ? ' - ' + festival.location : '') : festival.location || festival.name || undefined,
      description: description || undefined,
    };

    const startTime = validateIcsTime(set.startTime);
    if (!startTime) {
      events.push({
        ...base,
        summary: `${setArtistLabel(set)} (time TBA)`,
        dtstart: dateStr,
        dtend: addDaysCompact(set.date, 1),
        allDay: true,
      });
      continue;
    }

    const [sh, sm] = startTime.split(':').map(Number) as [number, number];
    // A start before 06:00 is the night of the festival day: the next calendar date (as getSetTimeBounds).
    const startOffset = sh < FESTIVAL_DAY_START_HOUR ? 1 : 0;
    const startDateStr = addDaysCompact(set.date, startOffset);
    const endTime = validateIcsTime(set.endTime);
    let endDateStr = startDateStr;
    let endHhmm: string;
    if (endTime) {
      if (endTime < startTime) endDateStr = addDaysCompact(set.date, startOffset + 1);
      endHhmm = endTime.replace(':', '');
    } else {
      const total = sh * 60 + sm + DEFAULT_SET_MINUTES;
      if (total >= 1440) endDateStr = addDaysCompact(set.date, startOffset + 1);
      const m = total % 1440;
      endHhmm = String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0');
    }
    const reminder = reminders[set.id] ?? (priority === 'must' ? profile.mustSeeLead : undefined);

    events.push({
      ...base,
      summary: setArtistLabel(set),
      dtstart: icsDateTime(startDateStr, startTime.replace(':', ''), festival.timeZone),
      dtend: icsDateTime(endDateStr, endHhmm, festival.timeZone),
      ...(Number.isInteger(reminder) && reminder > 0 ? { alarmMinutes: reminder } : {}),
    });
  }
  return events;
}
