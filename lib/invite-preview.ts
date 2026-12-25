// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

// Public crew-invite preview, shared by GET /crews/join-preview/:inviteCode and
// the server-rendered /join/:code page so both describe an invite the same way.

import { FESTIVAL_STATUS_LABEL } from '../packages/shared/src/constants/copy';
import { avatarInk, getAvatarColor } from '../packages/shared/src/utils/colors';
import { festivalStatus, resolveFestivalTimeZone } from '../packages/shared/src/utils/festivalTime';

export interface InvitePreview {
  crewName: string;
  ownerName: string | null;
  memberCount: number;
  maxMembers: number;
  spotsLeft: number;
  festivalId: string | null;
  festivalName: string | null;
  startDate: string | null;
  endDate: string | null;
  expiresAt: string | null;
}

type InvitePreviewResult =
  | { status: 'ok'; preview: InvitePreview; memberInitials: string[]; memberColors: string[]; festivalTimeZone: string | null }
  | { status: 'expired' }
  | { status: 'invalid' }
  | { status: 'locked' };

const MAX_FACES = 5;

/** One upper-case letter and the app's colour per member for the invite page faces, in join order. No names, ids or photos leave this function. */
function facesOf(members: any[]): { initial: string; color: string }[] {
  return members
    .map((m) => String(m.name || m.username || '').trim())
    .filter(Boolean)
    .slice(0, MAX_FACES)
    .map((name) => ({ initial: Array.from(name)[0]!.toUpperCase(), color: avatarInk(getAvatarColor(name)).background }));
}

const INVITE_CODE_PATTERN = /^[A-Z0-9]{4,12}$/;

export async function loadInvitePreview(
  { stores, getFestivalById }: { stores: any; getFestivalById: (id: string) => Promise<any> },
  rawCode: unknown,
): Promise<InvitePreviewResult> {
  const code = String(rawCode ?? '').trim().toUpperCase();
  if (!INVITE_CODE_PATTERN.test(code)) return { status: 'invalid' };

  const crew = await stores.crews.getByInviteCode(code);
  if (!crew) {
    const expired = await stores.crews.getExpiredByInviteCode(code);
    return { status: expired ? 'expired' : 'invalid' };
  }
  // T54: a locked crew shows only its status, so no member read happens.
  if (crew.inviteLocked) return { status: 'locked' };

  const [members, festivalRow] = await Promise.all([
    stores.crews.getMembers(crew.id),
    crew.festivalId ? getFestivalById(crew.festivalId) : null,
  ]);
  // A draft festival is not public: the invite then shows no festival.
  const festival = festivalRow?.publishedAt ? festivalRow : null;
  const owner = members.find((m: any) => m.role === 'owner');
  // Same derivation as the festival list (routes/festival-reads.ts): the festivals
  // table has no start/end columns, so the range comes from the day dates.
  const dates = (festival?.days || [])
    .map((d: any) => d.date)
    .filter(Boolean)
    .sort();
  const maxMembers = crew.maxMembers || 30;
  const faces = facesOf(members);

  return {
    status: 'ok',
    memberInitials: faces.map((face) => face.initial),
    memberColors: faces.map((face) => face.color),
    // Not part of the public preview contract: the invite page needs it to place "now" in the festival's day.
    festivalTimeZone: festival?.timeZone || null,
    preview: {
      crewName: crew.name,
      ownerName: owner?.name || owner?.username || null,
      memberCount: members.length,
      maxMembers,
      spotsLeft: Math.max(0, maxMembers - members.length),
      festivalId: festival ? crew.festivalId : null,
      festivalName: festival?.name || null,
      startDate: dates[0] || null,
      endDate: dates[dates.length - 1] || null,
      expiresAt: crew.inviteExpiresAt || null,
    },
  };
}

export { formatFestivalDateRange as formatInviteDateRange } from '../packages/shared/src/utils/format';

const MS_PER_DAY = 86_400_000;

// Building an Intl formatter is slow, so each is built once. The zones come from resolveFestivalTimeZone,
// which only returns valid ones.
const dayKeyFormats = new Map<string, Intl.DateTimeFormat>();

/** `YYYY-MM-DD` of `now` in the zone. */
function dayKeyIn(now: Date, timeZone: string): string {
  let format = dayKeyFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', { timeZone });
    dayKeyFormats.set(timeZone, format);
  }
  return format.format(now);
}

/**
 * "In 9 days", "Starts tomorrow", "Happening now" or "Ended"; null without dates. The phase
 * comes from the shared festivalStatus, so this page agrees with the festival pill in the app:
 * a festival is live from 00:00 on its first day in the festival's own zone. "Starts today" is
 * what remains when the festival has no zone and the server clock is a day behind its UTC date.
 */
export function inviteCountdown(
  startDate: string | null,
  endDate: string | null,
  now: Date = new Date(),
  timeZone: string | null = null,
): string | null {
  if (!startDate || !endDate) return null;
  const start = new Date(`${startDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) return null;
  const festival = { startDate, endDate, timeZone: timeZone ?? undefined } as Parameters<typeof festivalStatus>[0];
  const phase = festivalStatus(festival, null, now);
  if (!phase) return null;
  if (phase === 'past') return 'Ended';
  if (phase === 'ongoing') return FESTIVAL_STATUS_LABEL.ongoing;
  const zone = resolveFestivalTimeZone({ timeZone });
  const today = Date.parse(`${dayKeyIn(now, zone ?? 'UTC')}T00:00:00Z`);
  const days = Math.round((start.getTime() - today) / MS_PER_DAY);
  if (days <= 0) return 'Starts today';
  return days === 1 ? 'Starts tomorrow' : `In ${days} days`;
}
