/**
 * ICS (RFC 5545) calendar generation for the offline picks download on web and
 * mobile, and (through lib/helpers/ics-builder.ts) for the server's subscribed
 * feed and invite file.
 *
 * Timed events are emitted as UTC (`YYYYMMDDTHHMMSSZ`) when the festival has a
 * valid IANA `timeZone`, so a traveller's calendar shows the right absolute
 * instant. Without a zone they fall back to floating local time (no Z / TZID).
 */
import type { FestivalSet, Stage, Priority } from '../types';
import { PRIORITY_LABELS } from '../constants/config';
import { slugifySeriesInput } from './festivalSeries';
import { formatReminderLead } from './notificationSettings';
import { effectiveReminders } from './reminderSchedule';
import { FESTIVAL_DAY_START_HOUR, zonedWallTimeToMs } from './setStatus';

/** Escape a value for an ICS TEXT property (RFC 5545). */
export function escIcs(v: unknown): string {
  return String(v ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '');
}

/** Validate an HH:MM time; returns the string if valid, else null. */
export function validateIcsTime(t: unknown): string | null {
  if (typeof t !== 'string' || !/^\d{2}:\d{2}$/.test(t)) return null;
  const [hh, mm] = t.split(':').map(Number) as [number, number];
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return t;
}

/** Fold a content line per RFC 5545 (max 75 octets per line). */
export function foldIcsLine(line: string): string {
  let folded = '';
  let octets = 0;
  let limit = 75;
  for (const ch of line) {
    const cp = ch.codePointAt(0) as number;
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

interface IcsEvent {
  uid: string;
  summary: string;
  dtstart: string;
  dtend: string;
  location?: string;
  description?: string;
  dtstamp?: string;
  sequence?: number;
  /** All-day event: dtstart/dtend are `YYYYMMDD` dates, written as VALUE=DATE. */
  allDay?: boolean;
  /** Positive minutes before start for a display alarm. */
  alarmMinutes?: number;
}

/** Build a single VEVENT block. */
export function buildVEvent(ev: IcsEvent): string[] {
  const stamp =
    ev.dtstamp ||
    new Date()
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VEVENT',
    `DTSTAMP:${stamp}`,
    ev.allDay ? `DTSTART;VALUE=DATE:${ev.dtstart}` : `DTSTART:${ev.dtstart}`,
    ev.allDay ? `DTEND;VALUE=DATE:${ev.dtend}` : `DTEND:${ev.dtend}`,
    foldIcsLine(`SUMMARY:${escIcs(ev.summary)}`),
  ];
  if (ev.location) lines.push(foldIcsLine(`LOCATION:${escIcs(ev.location)}`));
  if (ev.description) lines.push(foldIcsLine(`DESCRIPTION:${escIcs(ev.description)}`));
  lines.push(`UID:${ev.uid}`);
  lines.push('STATUS:CONFIRMED');
  if (ev.alarmMinutes && ev.alarmMinutes > 0) {
    lines.push(
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      foldIcsLine(`DESCRIPTION:${escIcs(`${ev.summary} starts in ${formatReminderLead(ev.alarmMinutes)}`)}`),
      `TRIGGER:-PT${ev.alarmMinutes}M`,
      'END:VALARM',
    );
  }
  if (ev.sequence !== undefined) lines.push(`SEQUENCE:${ev.sequence}`);
  lines.push('END:VEVENT');
  return lines;
}

/** Build a complete VCALENDAR string from event descriptors. */
export function buildVCalendar(
  events: IcsEvent[],
  opts: { calendarName?: string; prodId?: string; extraHeaders?: string[] } = {},
): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${opts.prodId || '-//Festie//EN'}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    foldIcsLine(`X-WR-CALNAME:${escIcs(opts.calendarName)}`),
    ...(opts.extraHeaders ?? []),
  ];
  for (const event of events) {
    for (const line of buildVEvent(event)) lines.push(line);
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

function setArtistLabel(set: FestivalSet): string {
  if (set.artist) return set.artist;
  const names = (set.artists ?? []).map((a) => a.name).filter(Boolean);
  return names.length ? names.join(' b2b ') : 'Set';
}

interface PicksIcsResult {
  ics: string;
  fileName: string;
  timed: number;
  timeTba: number;
  skipped: number;
}

interface BuildPicksIcsOpts {
  festival: { id: string; name?: string; location?: string; timeZone?: string | null };
  sets: FestivalSet[];
  stages: Stage[];
  picks: Record<string, Priority>;
  notes?: Record<string, string>;
  origin?: string;
  reminders?: Record<string, number>;
  /** The profile's default lead for Must See picks; an explicit reminder wins. */
  mustSeeLead?: number | null;
}

/** `YYYY-MM-DD` plus `days`, as `YYYYMMDD` (UTC math, so no DST or zone drift). */
export function addDaysCompact(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

const DEFAULT_SET_MINUTES = 60;

/** `YYYYMMDD` + `HHMM` wall time as an ICS date-time: UTC `Z` in `timeZone`, floating when the zone is absent or unknown. */
function icsDateTime(date: string, hhmm: string, timeZone?: string | null): string {
  const floating = `${date}T${hhmm}00`;
  if (!timeZone) return floating;
  try {
    const ms = zonedWallTimeToMs(
      `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`,
      Number(hhmm.slice(0, 2)),
      Number(hhmm.slice(2, 4)),
      timeZone,
    );
    if (!Number.isFinite(ms)) return floating;
    return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  } catch {
    return floating;
  }
}

/**
 * Event descriptors for the picks in `picks`, from flattened sets: `sets` carry
 * `date` from their day, `stages` map ids to names, `picks`/`notes`/`reminders`
 * come from the profile. Sets with no valid date are skipped; sets with no valid
 * start become all-day events. Downloads and the server feed both use this.
 */
export function buildPicksIcsEvents(opts: BuildPicksIcsOpts) {
  const { festival, sets, stages, picks, notes = {}, origin = 'festie.us' } = opts;
  const reminders = effectiveReminders(opts.reminders, picks, opts.mustSeeLead);
  const stageMap = new Map(stages.map((s) => [s.id, s]));
  const events: IcsEvent[] = [];
  let timed = 0;
  let timeTba = 0;
  let skipped = 0;

  for (const set of sets) {
    const priority = picks[set.id];
    if (!priority) continue;
    if (!set.date || !/^\d{4}-\d{2}-\d{2}$/.test(set.date)) {
      skipped++;
      continue;
    }

    const stage = stageMap.get(set.stageId);
    const dateStr = set.date.replace(/-/g, '');
    const description = [[festival.name, PRIORITY_LABELS[priority] ?? priority].filter(Boolean).join(' · '), notes[set.id] || '', `https://${origin}/set/${set.id}`]
      .filter(Boolean)
      .join('\n');
    const base = {
      uid: `${set.id}-${festival.id}@${origin}`,
      location: stage ? stage.name + (festival.location ? ', ' + festival.location : '') : festival.location || festival.name || undefined,
      description,
    };
    const artist = setArtistLabel(set);

    const startTime = validateIcsTime(set.startTime);
    if (!startTime) {
      timeTba++;
      events.push({
        ...base,
        summary: `${artist} (time TBA)`,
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
    const reminder = reminders[set.id];

    timed++;
    events.push({
      ...base,
      summary: artist,
      dtstart: icsDateTime(startDateStr, startTime.replace(':', ''), festival.timeZone),
      dtend: icsDateTime(endDateStr, endHhmm, festival.timeZone),
      ...(Number.isInteger(reminder) && reminder! > 0 ? { alarmMinutes: reminder } : {}),
    });
  }

  return { events, timed, timeTba, skipped };
}

/** {@link buildPicksIcsEvents} wrapped in a calendar file, for a download. */
export function buildPicksIcsExport(opts: BuildPicksIcsOpts): PicksIcsResult {
  const { events, ...counts } = buildPicksIcsEvents(opts);
  const ics = buildVCalendar(events, { calendarName: `${opts.festival.name || 'Festival'} · My picks` });
  // A name with no Latin letters or digits leaves no slug, so the file is festie-picks.ics.
  const slug = slugifySeriesInput(opts.festival.name ?? '').replace(/^-+|-+$/g, '');
  return { ics, fileName: ['festie', slug, 'picks.ics'].filter(Boolean).join('-'), ...counts };
}

/** One-sentence summary of a download, for the post-export toast. */
export function describeIcsExport(r: Omit<PicksIcsResult, 'fileName'>): string {
  const n = r.timed + r.timeTba;
  if (n === 0) return 'None of your picks have a date yet, so there was nothing to add.';
  let text = `Added ${n} ${n === 1 ? 'set' : 'sets'} to your calendar file.`;
  if (r.timeTba > 0) {
    text +=
      r.timeTba === 1
        ? ' 1 has no set time yet, so it is an all-day event.'
        : ` ${r.timeTba} have no set time yet, so they are all-day events.`;
  }
  if (r.skipped > 0) {
    text +=
      r.skipped === 1
        ? ' 1 set was left out because its day has no date.'
        : ` ${r.skipped} sets were left out because their days have no date.`;
  }
  return text;
}
