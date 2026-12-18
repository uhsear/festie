// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Export generation — HTML rendering, set timing, crew overlap, serialization.
 */

import { escapeHtml } from './sanitize';
import { sanitizeColor } from './public-page';
import { COPY } from '../../packages/shared/src/constants/copy';
import { reminderLeadLabel } from '../../packages/shared/src/utils/picksPlan';
import { contrastRatioRgb, parseHex } from '../../packages/shared/src/utils/contrast';
import type { Profile } from '../types/contracts';
import { FESTIVAL_DAY_START_HOUR, festivalStartMinutes } from '../time-zone';

interface FestivalSet {
  id: string;
  artist: string;
  stageId?: string;
  startTime?: string | null;
  endTime?: string | null;
}

interface FestivalDay {
  id?: string;
  label?: string;
  date?: string;
  sets?: FestivalSet[];
}

interface ExportFestival {
  name?: string;
  location?: string;
  stages?: { id: string; name: string; color?: string }[];
  days?: FestivalDay[];
}

/** A set with its day, as buildFestivalSetList flattens it. */
interface ExportSet extends FestivalSet {
  dayIndex: number;
  dayLabel: string;
  dayDate: string;
}

interface ExportProfile {
  id?: string;
  name: string;
  picks?: Record<string, string>;
  notes?: Record<string, string>;
  reminders?: Record<string, number | string>;
}

type StageMap = Map<string, { name: string; color?: string }>;

/** What pickTimedFestivalSet answers: the set to show and why. */
interface TimedChoice<T> {
  mode: string;
  set: T;
}

interface AvatarUser {
  avatarKey?: string | null;
  avatarVersion?: string | number | null;
  [key: string]: unknown;
}

interface ProfileRecord extends ExportProfile {
  id: string;
  festivalId: string;
  userId: string;
  picks?: Profile['picks'];
  reminders?: Profile['reminders'];
  interests?: Profile['interests'];
  createdAt: string;
  updatedAt: string;
}

export function getAvatarColor(name: string) {
  const colors = ['#ff3366', '#00e8d0', '#ffb020', '#39ff14', '#ff8c00', '#4488ff', '#ff4444', '#e040fb', '#00e5ff', '#ffab00'];
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = name.charCodeAt(index) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}

// Dark or white initials, whichever clears the higher contrast on the avatar colour.
function getAvatarInk(background: string) {
  const bg = parseHex(background);
  if (!bg) return '#fff';
  return contrastRatioRgb(bg, [10, 10, 10]) >= contrastRatioRgb(bg, [255, 255, 255]) ? '#0a0a0a' : '#fff';
}

// Neutral chip with a coloured dot: the organiser colour never carries text. No stage, no chip.
function renderStageChip(stage: { name: string; color?: string } | undefined) {
  if (!stage) return '';
  return `<span class="stage"><span class="stage-dot" style="background:${escapeHtml(sanitizeColor(stage.color))}" aria-hidden="true"></span>${escapeHtml(stage.name)}</span>`;
}

function reminderChipLabel(lead: number) {
  return `Reminder ${reminderLeadLabel(lead)} before`;
}

export function getInitials(name: unknown) {
  // Split by code point so an emoji's surrogate pair is never cut in half, as in @festie/shared.
  const joined = String(name)
    .split(' ')
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toUpperCase();
  return Array.from(joined).slice(0, 2).join('');
}

// One formatter for the module: building an Intl.DateTimeFormat per call cost ~0.7 ms and retained memory on every export.
const TIME_FORMATTER = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });

// Mirrors @festie/shared formatTime in en-US: input that is not a time comes back unchanged.
export function formatTime(value: string | null | undefined) {
  if (!value) return '';
  const [hh = '0', mm = '00'] = value.split(':');
  const hours = Number.parseInt(hh, 10);
  const minutes = Number.parseInt(mm, 10);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return value;
  return TIME_FORMATTER.format(Date.UTC(2000, 0, 1, hours, minutes)).replace(/\s/g, ' ');
}


/** Decimal amount (string or number) to integer cents. 0 for a non-finite value, as in @festie/shared. */
export function toCents(value: number | string) {
  const cents = Math.round(Number(value) * 100);
  return Number.isFinite(cents) ? cents : 0;
}

// "$12.40", "€12.40". Every crew currency has 2 decimal places, so cents / 100 is exact.
export function formatMoney(cents: number, currency: string) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
}

export function formatExportTimestamp(value: string | number | Date | null | undefined) {
  if (!value) return '';
  const stamp = new Date(value);
  if (Number.isNaN(stamp.getTime())) return '';
  return stamp.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

export function timeToMinutes(value: string | null | undefined) {
  if (!value) return 0;
  const [hours = 0, minutes = 0] = value.split(':').map((part) => Number.parseInt(part, 10));
  return (hours * 60) + minutes;
}

export function buildSetDateStamp(dayDate: string | null | undefined, timeValue: string | null | undefined) {
  if (!dayDate || !timeValue) return null;
  const stamp = new Date(`${dayDate}T${timeValue}:00`);
  if (Number.isNaN(stamp.getTime())) return null;
  // A time before the festival-day start belongs to the night after the labelled day.
  if (stamp.getHours() < FESTIVAL_DAY_START_HOUR) stamp.setDate(stamp.getDate() + 1);
  return stamp;
}

export function getSetTiming(set: Pick<ExportSet, 'dayDate' | 'startTime' | 'endTime'>) {
  const start = buildSetDateStamp(set.dayDate, set.startTime);
  let end = buildSetDateStamp(set.dayDate, set.endTime);
  if (start && end && end <= start) end = new Date(end.getTime() + (24 * 60 * 60 * 1000));
  return { start, end };
}

/** Day order, then timed sets by festival-day minutes (after-midnight sets last), untimed sets after, then artist. */
function compareExportSets(
  left: Pick<ExportSet, 'dayIndex' | 'startTime' | 'artist'>,
  right: Pick<ExportSet, 'dayIndex' | 'startTime' | 'artist'>,
) {
  if (left.dayIndex !== right.dayIndex) return left.dayIndex - right.dayIndex;
  if (left.startTime && right.startTime) {
    return festivalStartMinutes(left.startTime) - festivalStartMinutes(right.startTime) || left.artist.localeCompare(right.artist);
  }
  if (left.startTime) return -1;
  if (right.startTime) return 1;
  return left.artist.localeCompare(right.artist);
}

// any[]: tests index the list and its entries without an undefined check.
export function buildFestivalSetList(festival: ExportFestival): any[] {
  return (festival.days || [])
    .flatMap((day, dayIndex) => (day.sets || []).map((set) => ({
      ...set,
      dayIndex,
      dayLabel: day.label || day.date || 'Day',
      dayDate: day.date || '',
    })))
    .sort(compareExportSets);
}

export function pickTimedFestivalSet<T extends Pick<ExportSet, 'dayDate' | 'startTime' | 'endTime'>>(
  items: T[],
  exportedAt: string | number | Date | undefined,
): TimedChoice<T> | null {
  if (items.length === 0) return null;
  const exportedTime = new Date(exportedAt as string);
  // An unparseable exportedAt returns the first set itself, not a { mode, set } choice (pre-existing; the callers then read both as undefined).
  if (Number.isNaN(exportedTime.getTime())) return items[0] as unknown as TimedChoice<T>;

  const current = items.find((entry) => {
    const { start, end } = getSetTiming(entry);
    return start && end && start <= exportedTime && exportedTime < end;
  });
  if (current) return { mode: 'Live now', set: current };

  const next = items.find((entry) => {
    const { end } = getSetTiming(entry);
    return !end || end > exportedTime;
  });
  if (next) return { mode: 'Next move', set: next };

  return { mode: 'Next move', set: items[0] as T };
}

export function getExportPickLabel(priority: string | undefined) {
  return ({
    must: 'Must See',
    'want-to-see': 'Want to See',
    maybe: 'Maybe',
  } as Record<string, string>)[priority as string] || 'Saved';
}

export function getExportPickChipClass(priority: string | undefined) {
  return ({
    must: 'chip-must',
    'want-to-see': 'chip-want',
    maybe: 'chip-maybe',
  } as Record<string, string>)[priority as string] || 'chip-accent';
}

export function formatSetRangeLabel(set: Pick<ExportSet, 'dayLabel' | 'startTime' | 'endTime'>) {
  if (!set.startTime) return `${set.dayLabel} · TBA`;
  const timeLabel = set.endTime
    ? `${formatTime(set.startTime)} - ${formatTime(set.endTime)}`
    : formatTime(set.startTime);
  return `${set.dayLabel} · ${timeLabel}`;
}

export function formatSetLocationLabel(set: Pick<ExportSet, 'dayLabel' | 'startTime' | 'endTime' | 'stageId'>, stageMap: StageMap) {
  const stage = stageMap.get(set.stageId as string) || { name: COPY.tba.stage };
  return `${formatSetRangeLabel(set)} · ${stage.name}`;
}

export function getExportCurrentOrNextPickedSet(sets: ExportSet[], profile: Partial<ExportProfile>, exportedAt: string | number | Date | undefined) {
  const picked = sets.filter((set) => profile.picks?.[set.id]);
  return pickTimedFestivalSet(picked, exportedAt);
}

// any[]: tests index the items without an undefined check.
export function getExportReminderItems(sets: ExportSet[], profile: Partial<ExportProfile>): any[] {
  return sets
    .map((set) => ({
      set,
      lead: Number(profile.reminders?.[set.id] || 0) || 0,
      startsAt: buildSetDateStamp(set.dayDate, set.startTime),
    }))
    .filter((entry) => entry.lead > 0)
    .sort((left, right) => (
      (left.startsAt?.getTime() || Number.MAX_SAFE_INTEGER)
      - (right.startsAt?.getTime() || Number.MAX_SAFE_INTEGER)
    ));
}

export function formatCrewOverlapLabel(names: string[]) {
  if (names.length === 0) return 'No shared set yet';
  if (names.length === 1) return `${names[0]} also saved this`;
  if (names.length === 2) return `${names[0]} and ${names[1]} also saved this`;
  return `${names[0]} + ${names.length - 1} others also saved this`;
}

export function getExportNextCrewOverlap(
  sets: ExportSet[],
  profile: Partial<ExportProfile>,
  allProfiles: ExportProfile[],
  exportedAt: string | number | Date | undefined,
) {
  const overlapEntries = sets
    .map((set) => {
      if (!profile.picks?.[set.id]) return null;
      const others = allProfiles
        .filter((otherProfile) => otherProfile.id !== profile.id && otherProfile.picks?.[set.id])
        .map((otherProfile) => otherProfile.name);
      if (others.length === 0) return null;
      return { ...set, otherNames: others };
    })
    .filter((entry) => entry !== null);

  const choice = pickTimedFestivalSet(overlapEntries, exportedAt);
  if (!choice) return null;
  return {
    mode: choice.mode,
    set: choice.set,
    otherNames: choice.set.otherNames,
  };
}


export function buildAvatarUrl(user: AvatarUser | null | undefined) {
  if (!user?.avatarKey || !user?.avatarVersion) return null;
  return `/uploads/avatars/${user.avatarKey}.webp?v=${encodeURIComponent(user.avatarVersion)}`;
}



export function serializeOwnProfile(profile: ProfileRecord, user: AvatarUser | null = null) {
  return {
    id: profile.id,
    festivalId: profile.festivalId,
    userId: profile.userId,
    name: profile.name,
    avatarUrl: buildAvatarUrl(user),
    picks: profile.picks || {},
    notes: profile.notes || {},
    reminders: profile.reminders || {},
    // Interest marks are private to their owner, so only this serializer carries them.
    interests: profile.interests || {},
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}

/** An unclaimed imported profile has no user. */
export function serializeProfileForViewer(profile: Omit<ProfileRecord, 'userId'> & { userId: string | null }, viewerUserId: string | undefined, user: AvatarUser | null = null) {
  const result: Record<string, unknown> = {
    id: profile.id,
    festivalId: profile.festivalId,
    name: profile.name,
    avatarUrl: buildAvatarUrl(user),
    picks: profile.picks || {},
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    userId: profile.userId,
  };

  if (profile.userId === viewerUserId) {
    result.notes = profile.notes || {};
    result.reminders = profile.reminders || {};
    result.interests = profile.interests || {};
  }

  return result;
}

export function buildExportHtml(
  template: string,
  festival: ExportFestival,
  profile: Partial<ExportProfile>,
  allProfiles: ExportProfile[],
  exportedAt: string | number | Date | undefined,
) {
  const stageMap: StageMap = new Map((festival.stages || []).map((stage) => [stage.id, stage]));
  const sets = buildFestivalSetList(festival);
  const reminders = getExportReminderItems(sets, profile);
  const reminderMap = new Map(reminders.map((entry) => [entry.set.id, entry.lead]));
  const nextMove = getExportCurrentOrNextPickedSet(sets, profile, exportedAt);
  const crewOverlap = getExportNextCrewOverlap(sets, profile, allProfiles, exportedAt);
  const picks = profile.picks || {};
  const notes = profile.notes || {};
  const overviewMarkup = `<div class="overview-grid">
    <div class="overview-card"><span class="overview-label">Total picks</span><strong>${escapeHtml(String(Object.keys(picks).length))}</strong><div class="overview-meta">${escapeHtml(`${festival.days?.length || 0} festival days loaded`)}</div></div>
    <div class="overview-card"><span class="overview-label">Must see</span><strong>${escapeHtml(String(Object.values(picks).filter((value) => value === 'must').length))}</strong><div class="overview-meta">Highest-priority saves</div></div>
    <div class="overview-card"><span class="overview-label">Private notes</span><strong>${escapeHtml(String(Object.keys(notes).length))}</strong><div class="overview-meta">Only included in your export</div></div>
    <div class="overview-card"><span class="overview-label">Reminders</span><strong>${escapeHtml(String(reminders.length))}</strong><div class="overview-meta">Timed alerts on this device</div></div>
  </div>`;

  const nextMoveMarkup = nextMove?.set
    ? `<div class="snapshot-card"><span class="snapshot-kicker">${escapeHtml(nextMove.mode)}</span><h3>${escapeHtml(nextMove.set.artist)}</h3><p>${escapeHtml(formatSetLocationLabel(nextMove.set, stageMap))}</p><div class="snapshot-chips"><span class="chip ${escapeHtml(getExportPickChipClass(picks[nextMove.set.id]))}">${escapeHtml(getExportPickLabel(picks[nextMove.set.id]))}</span>${reminderMap.has(nextMove.set.id) ? `<span class="chip chip-reminder">${escapeHtml(reminderChipLabel(reminderMap.get(nextMove.set.id) as number))}</span>` : ''}</div></div>`
    : '<div class="snapshot-card"><span class="snapshot-kicker">Next move</span><h3>Nothing lined up yet</h3><p>Save a few sets in Festie and your next move will appear here.</p></div>';

  const overlapMarkup = crewOverlap?.set
    ? `<div class="snapshot-card"><span class="snapshot-kicker">Crew overlap</span><h3>${escapeHtml(crewOverlap.set.artist)}</h3><p>${escapeHtml(`${formatCrewOverlapLabel(crewOverlap.otherNames)} · ${formatSetLocationLabel(crewOverlap.set, stageMap)}`)}</p><div class="snapshot-meta">${escapeHtml(crewOverlap.mode)}</div></div>`
    : '<div class="snapshot-card"><span class="snapshot-kicker">Crew overlap</span><h3>No shared set yet</h3><p>When your crew saves the same set, the next overlap will show up here.</p></div>';

  const liveMarkup = `<section class="section"><h2 class="section-title"><span class="dot" style="background:${escapeHtml('#39ff14')}"></span>Live Snapshot</h2><div class="snapshot-grid">${nextMoveMarkup}${overlapMarkup}</div></section>`;

  const remindersMarkup = reminders.length > 0
    ? `<section class="section"><h2 class="section-title"><span class="dot" style="background:${escapeHtml('#ffb020')}"></span>Upcoming reminders</h2><div class="reminder-list">${reminders.slice(0, 4).map((entry) => `<div class="reminder-item"><div class="reminder-copy"><strong>${escapeHtml(entry.set.artist)}</strong><span>${escapeHtml(formatSetLocationLabel(entry.set, stageMap))}</span></div><span class="chip chip-reminder">${escapeHtml(reminderChipLabel(entry.lead))}</span></div>`).join('')}</div></section>`
    : '';

  const categories: [string, string, string][] = [
    ['must', 'Must See', '#ff3366'],
    ['want-to-see', 'Want to See', '#00e8d0'],
    ['maybe', 'Maybe', '#ffb020'],
  ];

  const sections = categories
    .map(([priority, label, color]) => {
      const items = sets
        .filter((set) => profile.picks?.[set.id] === priority)
        .sort(compareExportSets);

      if (items.length === 0) return '';

      const rows = items
        .map((set) => {
          const stage = stageMap.get(set.stageId);
          const others = allProfiles.filter((otherProfile) => otherProfile.id !== profile.id && otherProfile.picks?.[set.id]);
          const friendMarkup = others.length > 0
            ? `<span class="friends">${others
                .map((otherProfile) => {
                  const colorValue = getAvatarColor(otherProfile.name);
                  const initials = getInitials(otherProfile.name);
                  return `<span class="mini-avatar" style="background:${escapeHtml(colorValue)};color:${getAvatarInk(colorValue || '')}" title="${escapeHtml(otherProfile.name)}" role="img" aria-label="${escapeHtml(otherProfile.name)}">${escapeHtml(initials)}</span>`;
                })
                .join('')}</span>`
            : '<span class="solo">Only you</span>';
          const note = profile.notes?.[set.id]
            ? `<div class="note"><span class="vh">Note: </span>${escapeHtml(profile.notes[set.id])}</div>`
            : '';
          const reminderChip = reminderMap.has(set.id)
            ? `<span class="chip chip-reminder">${escapeHtml(reminderChipLabel(reminderMap.get(set.id) as number))}</span>`
            : '';

          return `<div class="set-row"><span class="time">${escapeHtml(formatSetRangeLabel(set))}</span><span class="artist">${escapeHtml(set.artist)}</span>${renderStageChip(stage)}${reminderChip ? `<span class="set-badges">${reminderChip}</span>` : ''}${friendMarkup}</div>${note}`;
        })
        .join('');

      return `<section class="section"><h2 class="section-title"><span class="dot" style="background:${escapeHtml(color)}"></span>${escapeHtml(label)} (${items.length})</h2>${rows}</section>`;
    })
    .join('');

  const content = sections || '<div class="empty-state"><p>No sets picked yet.</p></div>';

  const crewMembers = allProfiles.filter((p) => p.id !== profile.id && Object.keys(p.picks || {}).length > 0);
  let crewMarkup = '';
  if (crewMembers.length > 0) {
    const crewRows = crewMembers.map((member) => {
      const memberPicks = member.picks || {};
      const memberSets = sets
        .filter((s) => memberPicks[s.id])
        .sort(compareExportSets);
      const myPicks = profile.picks || {};
      const shared = memberSets.filter((s) => myPicks[s.id]).length;
      const colorValue = getAvatarColor(member.name);
      const initials = getInitials(member.name);

      const setRows = memberSets.map((set) => {
        const stage = stageMap.get(set.stageId);
        const pri = memberPicks[set.id];
        const priClass = pri === 'must' ? 'chip-must' : pri === 'want-to-see' ? 'chip-want' : 'chip-maybe';
        const priLabel = pri === 'must' ? 'Must' : pri === 'want-to-see' ? 'Want' : 'Maybe';
        const overlap = myPicks[set.id] ? ' (shared)' : '';
        return `<div class="set-row"><span class="time">${escapeHtml(formatSetRangeLabel(set))}</span><span class="artist">${escapeHtml(set.artist)}${overlap}</span>${renderStageChip(stage)}<span class="chip ${priClass}">${escapeHtml(priLabel)}</span></div>`;
      }).join('');

      return `<div class="crew-member-section"><div class="crew-member-header"><span class="mini-avatar" style="background:${escapeHtml(colorValue)};color:${getAvatarInk(colorValue || '')}" aria-hidden="true">${escapeHtml(initials)}</span><strong>${escapeHtml(member.name)}</strong><span class="crew-meta">${memberSets.length} ${memberSets.length === 1 ? 'pick' : 'picks'} &middot; ${shared} shared</span></div>${setRows}</div>`;
    }).join('');

    crewMarkup = `<section class="section"><h2 class="section-title"><span class="dot" style="background:#a78bfa"></span>Crew schedules (${crewMembers.length})</h2>${crewRows}</section>`;
  }

  const values: Record<string, string> = {
    TITLE: escapeHtml(festival.name),
    SUBTITLE: escapeHtml(`${profile.name}'s Schedule${festival.location ? ` - ${festival.location}` : ''}`),
    OVERVIEW: overviewMarkup,
    LIVE: liveMarkup,
    REMINDERS: remindersMarkup,
    SECTIONS: content + crewMarkup,
    EXPORTED_AT: escapeHtml(new Date(exportedAt as string).toLocaleString()),
  };
  // One pass with a function replacement: `$&` or `$$` in a name stays literal, and a name that spells another
  // placeholder is not substituted a second time.
  return template.replace(/__(TITLE|SUBTITLE|OVERVIEW|LIVE|REMINDERS|SECTIONS|EXPORTED_AT)__/g, (_match: string, key: string) => values[key]!);
}

export function serializeExportCrewProfile(profile: ExportProfile) {
  return {
    id: profile.id,
    name: profile.name,
    picks: profile.picks || {},
  };
}
