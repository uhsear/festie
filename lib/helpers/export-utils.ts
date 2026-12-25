// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Export generation — HTML rendering, set timing, crew overlap, serialization.
 */

import { escapeHtml } from './sanitize';
import { stripPath } from '../../packages/shared/src/brand/clothStrips';
import { FESTIE_ICON_VIEWBOX, festieIconParts } from '../../packages/shared/src/brand/icons';
import { PRIORITY_LABEL, PRIORITY_LABELS } from '../../packages/shared/src/constants/config';
import { COPY } from '../../packages/shared/src/constants/copy';
import type { Priority, FestivalSet as SharedFestivalSet } from '../../packages/shared/src/types/domain';
import { getInitials as sharedGetInitials } from '../../packages/shared/src/utils/colors';
import { detectConflicts } from '../../packages/shared/src/utils/conflicts';
import { dayAfter } from '../../packages/shared/src/utils/dayPoster';
import { posterBand } from '../../packages/shared/src/utils/festivalTint';
import { formatTime as sharedFormatTime, timeToMinutes as sharedTimeToMinutes } from '../../packages/shared/src/utils/format';
import { inkOn } from '../../packages/shared/src/utils/lockscreenModel';
import { reminderLeadLabel } from '../../packages/shared/src/utils/picksPlan';
import { fmtDurationMinutes, formatDayChip } from '../../packages/shared/src/utils/scheduleFormat';
import { startsAfterMidnight } from '../../packages/shared/src/utils/setStatus';
import type { Profile } from '../types/contracts';
import { FESTIVAL_DAY_START_HOUR, festivalStartMinutes } from '../time-zone';
import { checkedDayLabel } from '../../packages/shared/src/utils/scheduleFormat';

export { toCents } from '../../packages/shared/src/utils/money';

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

function reminderLabel(lead: number) {
  return `Reminder ${reminderLeadLabel(lead)} before`;
}

export function getInitials(name: unknown) {
  return sharedGetInitials(String(name));
}

// The wrappers below take null, because the server passes stored values that can be null.
export function formatTime(value: string | null | undefined) {
  return sharedFormatTime(value ?? undefined, 'en-US');
}

export function timeToMinutes(value: string | null | undefined) {
  return sharedTimeToMinutes(value ?? undefined);
}

// "$12.40", "€12.40". Every crew currency has 2 decimal places, so cents / 100 is exact.
export function formatMoney(cents: number, currency: string) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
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
      dayLabel: checkedDayLabel(day) || day.date || 'Day',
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
  return PRIORITY_LABELS[priority as Priority] || 'Saved';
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

// ── The printable page ───────────────────────────────────────────────
// public/export-template.html holds the head, the Festie name and the styles; the functions below fill it.

const PICK_ICON = { must: 'must', 'want-to-see': 'want', maybe: 'maybe' } as const satisfies Record<Priority, string>;
const pickWord = (priority: string | undefined) => PRIORITY_LABEL[priority as Priority] ?? PRIORITY_LABEL.maybe;

/** The strip of cloth behind the name of a day, in a 100 x 24 box that stretches to the text. */
const DAY_STRIP = stripPath(() => 0, { top: 3, bottom: 21, w: 98, a: 3, cut: true });

/** An icon in the colour of its text. A Must is filled, as in the app. */
function renderIcon(name: 'must' | 'want' | 'maybe' | 'clash') {
  const paths = festieIconParts(name).map((part) =>
    `<path fill="${name === 'must' ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${part.strokeWidth ?? 2.4}" stroke-linejoin="round" stroke-linecap="round" d="${part.d}"/>`);
  return `<svg class="ico" viewBox="${FESTIE_ICON_VIEWBOX}" aria-hidden="true">${paths.join('')}</svg>`;
}

interface RowDetails {
  stageName: string | undefined;
  /** Plain text after the rating: who else goes, a reminder. */
  facts: string[];
  clashes?: string[];
  note?: string;
}

/** `priority` is undefined for a set that is not picked: its row shows no rating. */
function renderSetRow(set: ExportSet, priority: string | undefined, { stageName, facts, clashes = [], note }: RowDetails) {
  const icon = PICK_ICON[priority as Priority] ?? 'maybe';
  const parts = [
    ...(stageName ? [escapeHtml(stageName)] : []),
    ...(priority ? [`<span class="rate">${renderIcon(icon)}${escapeHtml(pickWord(priority))}</span>`] : []),
    ...facts.map((fact) => escapeHtml(fact)),
    ...clashes.map((clash) => `<b>${renderIcon('clash')}${escapeHtml(clash)}</b>`),
  ];
  const end = set.startTime && set.endTime ? `<small>to ${escapeHtml(formatTime(set.endTime))}</small>` : '';
  const time = `<div class="time">${set.startTime ? escapeHtml(formatTime(set.startTime)) : 'TBA'}${end}</div>`;
  const noteMarkup = note ? `<div class="note"><span class="vh">Note: </span>${escapeHtml(note)}</div>` : '';
  return `<div class="set-row ${icon}">${time}<div><div class="artist">${escapeHtml(set.artist)}</div><div class="facts">${parts.map((part) => `<span>${part}</span>`).join('')}</div>${noteMarkup}</div></div>`;
}

/** One block per festival day, for sets in the order of buildFestivalSetList. The owner's days stand on a strip of cloth. */
function renderDays(sets: ExportSet[], renderRow: (set: ExportSet) => string, owner: boolean) {
  const [dayTag, partTag] = owner ? ['h2', 'h3'] : ['h4', 'h5'];
  const cloth = owner
    ? `<svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true"><path fill="var(--cloth)" d="${DAY_STRIP}"/></svg>`
    : '';
  const blocks = [...new Set(sets.map((set) => set.dayIndex))].map((dayIndex) => {
    const day = sets.filter((set) => set.dayIndex === dayIndex);
    const { dayLabel, dayDate } = day[0]!;
    const { label, date } = formatDayChip({ label: dayLabel === dayDate ? '' : dayLabel, date: dayDate });
    const late = day.find((set) => startsAfterMidnight(set.startTime));
    // Without this line, a set with no time would read as one after midnight.
    const untimed = late && day.find((set) => !set.startTime);
    const nextDay = dayAfter(dayDate);
    const partTitle = (set: ExportSet) => {
      if (set === late) return `After midnight${nextDay ? ` · ${nextDay}` : ''}`;
      return set === untimed ? 'No set time yet' : '';
    };
    const rows = day.map((set) => {
      const title = partTitle(set);
      return `${title ? `<${partTag} class="late">${escapeHtml(title)}</${partTag}>` : ''}${renderRow(set)}`;
    });
    const heading = `<span>${escapeHtml(label)}${date ? `<small>${escapeHtml(date)}</small>` : ''}</span>`;
    return `<section class="section"><${dayTag} class="${owner ? 'day' : 'minor'}">${cloth}${heading}</${dayTag}>${rows.join('')}</section>`;
  });
  return blocks.join('');
}

/** "30 min clash with Fisher", for the later set of each pair of picks that overlap. */
function clashLabels(sets: ExportSet[], picks: Record<string, string>) {
  const labels = new Map<string, string[]>();
  const pairs = detectConflicts(sets as unknown as SharedFestivalSet[], (id) => picks[id] as Priority | undefined);
  // `sets` is in time order, so setB is the later one.
  for (const { setA, setB, overlapMinutes } of pairs) {
    labels.set(setB.id, [...(labels.get(setB.id) ?? []), `${fmtDurationMinutes(overlapMinutes)} clash with ${setA.artist}`]);
  }
  return labels;
}

const renderFact = (count: number, label: string) => `<div><strong>${count}</strong><span>${label}</span></div>`;
const renderSnapshot = (kicker: string, artist: string, text: string) =>
  `<div class="snapshot-card"><span>${escapeHtml(kicker)}</span><h3>${escapeHtml(artist)}</h3><p>${escapeHtml(text)}</p></div>`;

export function buildExportHtml(
  template: string,
  festival: ExportFestival,
  profile: Partial<ExportProfile>,
  allProfiles: ExportProfile[],
  exportedAt: string | number | Date | undefined,
) {
  const stageMap: StageMap = new Map((festival.stages || []).map((stage) => [stage.id, stage]));
  const stageNameOf = (set: ExportSet) => stageMap.get(set.stageId as string)?.name;
  const sets: ExportSet[] = buildFestivalSetList(festival);
  const picks = profile.picks || {};
  const notes = profile.notes || {};
  const others = allProfiles.filter((other) => other.id !== profile.id);
  const reminders = getExportReminderItems(sets, profile);
  const reminderMap = new Map<string, number>(reminders.map((entry) => [entry.set.id, entry.lead]));

  const mine = sets.filter((set) => picks[set.id]);
  const clashes = clashLabels(mine, picks);
  const myDays = renderDays(mine, (set) => {
    const names = others.filter((other) => other.picks?.[set.id]).map((other) => other.name);
    const lead = reminderMap.get(set.id);
    return renderSetRow(set, picks[set.id], {
      stageName: stageNameOf(set),
      facts: [...(names.length ? [`with ${names.join(', ')}`] : []), ...(lead ? [reminderLabel(lead)] : [])],
      clashes: clashes.get(set.id),
      note: notes[set.id],
    });
  }, true);

  // A reminder needs no pick, so a set that is only reminded of has no row among the days.
  const reminderRows = reminders
    .filter((entry) => !picks[entry.set.id])
    .map(({ set, lead }) => renderSetRow(set, undefined, {
      stageName: stageNameOf(set),
      facts: [set.dayLabel, reminderLabel(lead)],
      note: notes[set.id],
    }));

  const crewMembers = others.filter((other) => Object.keys(other.picks || {}).length > 0);
  const crewRows = crewMembers.map((member) => {
    const theirs = sets.filter((set) => member.picks?.[set.id]);
    const shared = theirs.filter((set) => picks[set.id]).length;
    const days = renderDays(theirs, (set) => renderSetRow(set, member.picks?.[set.id], {
      stageName: stageNameOf(set),
      facts: picks[set.id] ? ['shared'] : [],
    }), false);
    return `<div class="crew-member-section"><h3>${escapeHtml(member.name)}<small>${theirs.length} ${theirs.length === 1 ? 'pick' : 'picks'} &middot; ${shared} shared</small></h3>${days}</div>`;
  });

  const nextMove = getExportCurrentOrNextPickedSet(sets, profile, exportedAt);
  const overlap = getExportNextCrewOverlap(sets, profile, allProfiles, exportedAt);
  const snapshots = [
    ...(nextMove?.set
      ? [renderSnapshot(nextMove.mode, nextMove.set.artist, `${formatSetLocationLabel(nextMove.set, stageMap)} · ${pickWord(picks[nextMove.set.id])}`)]
      : []),
    ...(overlap?.set
      ? [renderSnapshot('Crew overlap', overlap.set.artist, `${formatCrewOverlapLabel(overlap.otherNames)} · ${formatSetLocationLabel(overlap.set, stageMap)}`)]
      : []),
  ];

  const { colour } = posterBand(festival.name);
  const values: Record<string, string> = {
    // Two colours from code, never from a user.
    CLOTH: `--cloth:${colour};--cloth-ink:${inkOn(colour)}`,
    TITLE: escapeHtml(festival.name),
    SUBTITLE: escapeHtml(`${profile.name}'s Schedule${festival.location ? ` - ${festival.location}` : ''}`),
    OVERVIEW: `<div class="overview-grid">${renderFact(Object.keys(picks).length, 'Total picks')}${renderFact(Object.values(picks).filter((value) => value === 'must').length, 'Must see')}${renderFact(Object.keys(notes).length, 'Private notes')}${renderFact(reminders.length, 'Reminders')}</div>`,
    LIVE: `<div class="snapshot-grid">${snapshots.join('')}</div>`,
    // The reminder of a picked set stands in the row of that set.
    REMINDERS: reminderRows.length
      ? `<section class="section"><h2 class="crew-title">Reminders for sets you have not picked</h2>${reminderRows.join('')}</section>`
      : '',
    SECTIONS: (myDays || '<div class="empty-state"><p>No sets picked yet.</p></div>')
      + (crewRows.length ? `<section class="crew"><h2 class="crew-title">Crew schedules (${crewRows.length})</h2>${crewRows.join('')}</section>` : ''),
    EXPORTED_AT: escapeHtml(new Date(exportedAt as string).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })),
  };
  // One pass with a function replacement: `$&` or `$$` in a name stays literal, and a name that spells another
  // placeholder is not substituted a second time.
  return template.replace(/__(CLOTH|TITLE|SUBTITLE|OVERVIEW|LIVE|REMINDERS|SECTIONS|EXPORTED_AT)__/g, (_match: string, key: string) => values[key]!);
}

export function serializeExportCrewProfile(profile: ExportProfile) {
  return {
    id: profile.id,
    name: profile.name,
    picks: profile.picks || {},
  };
}
