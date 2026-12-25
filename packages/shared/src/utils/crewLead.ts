/**
 * crewLead.ts: what leads Find, Plan, Crew plan and Money: which answer, which figure and which one filled button.
 * Pure: the clock comes in. Import it by its own path (`@festie/shared/utils/crewLead`); it is not in the barrel, so
 * the start of the web app never loads it.
 *
 * `main` names the only filled button of the view. Null means that the view has none.
 */
import type {
  CrewExpense,
  CrewMeetingPoint,
  CrewPoll,
  CrewSettlement,
  CrewSettlementPlan,
  FestivalDay,
  FestivalSet,
  Profile,
  SosEntry,
} from '../types/domain';
import { meetingPointKind } from '../constants/copy';
import { hasUnsettledBalance } from './crewBadge';
import type { SelectCrewFacesInput } from './crewFaces';
import { openPollState } from './crewManage';
import { buildSlots, groupSlotPicks, type SlotGroup } from './crewPlan';
import { isPending, payOptionsFor } from './crewWrites';
import {
  festivalStartCopy,
  fmtStartsIn,
  fmtZonedClock,
  logicalDayEndAt,
  selectActiveMeet,
  selectActiveSos,
  selectNowNext,
  startsInIsRelative,
} from './dayOf';
import { myBalance, myPayments } from './expenseView';
import { etaMinutes, type Coord } from './geo';
import { isInFlight } from './inFlightRows';
import { formatCountdown } from './liveLocation';
import { extractMeetingPointPins } from './mapPins';
import { isFixRecent } from './mapPlace';
import { formatCents, isPaymentWaiting, settlementPayments, toCents } from './money';
import { splitPolls, tallyPoll } from './polls';
import { getSetTimeBounds } from './setStatus';

/** Your own last position, as `useLastKnownFix` gives it. */
export type Viewer = SelectCrewFacesInput['viewer'];

/** Whole minutes on foot, at least 1. Null while your own position is unknown or old, or the place is out of walking range. */
export function walkMinutesTo(viewer: Viewer, coord: Coord | null, nowMs: number): number | null {
  const minutes = isFixRecent(viewer.at, nowMs) ? etaMinutes(viewer.coord, coord) : null;
  return minutes === null ? null : Math.max(1, minutes);
}

export const walkWords = (minutes: number): string => `${minutes} min walk`;

/** Everyone who needs help, in the order to show them: friends first, newest first, then you. */
export function sosOrder(sos: ReadonlyArray<SosEntry>, selfUserId: string): SosEntry[] {
  const newest = selectActiveSos(sos, null);
  return [...newest.filter((e) => e.userId !== selfUserId), ...newest.filter((e) => e.userId === selfUserId)];
}

/* ---------- Find ---------- */

export interface FindLeadInput {
  /** From useActiveSos(). A block never hides an SOS. */
  sos: ReadonlyArray<SosEntry>;
  selfUserId: string;
  /** From useCheckIn(). */
  checkin: { dueAt: string } | null;
  /** From useFestivalEnded(crew): over or archived. */
  ended: boolean;
  /** True when the Crew Wrap can be opened now. */
  hasWrap: boolean;
  /** Everybody in the crew, with you. 0 while the list has not loaded. */
  memberCount: number;
  meetingPoints: ReadonlyArray<CrewMeetingPoint>;
  /** Days and zone of the crew's own festival (festivalForCrew), else none. */
  days: ReadonlyArray<FestivalDay>;
  timeZone?: string;
  viewer: Viewer;
  nowMs: number;
}

export interface FindLead {
  kind: 'sos' | 'timer' | 'over' | 'before' | 'solo' | 'meet' | 'emergency' | 'none';
  /** The large text: `8:00 PM`, `24 min left`, `in 12 days`, `4 min walk`. Null when there is none. */
  figure: string | null;
  /** The small text beside it: `in 49 min, 6 min walk`, `now`, `Thu, Dec 24`. */
  unit: string | null;
  /**
   * guide: "Guide me". safe: "I'm safe". ok: "I'm OK". wrap: "See your Crew Wrap". add-point: "Add meeting point".
   * share-invite: "Share link". coming: "I'll be there".
   */
  main: 'guide' | 'safe' | 'ok' | 'wrap' | 'add-point' | 'share-invite' | 'coming' | null;
  /** `meet` and `emergency`: the point that leads. */
  point?: CrewMeetingPoint;
  /** `meet`: when, epoch ms. `timer`: the time to check in by. */
  atMs?: number;
  /** `sos`: the person whose row has the filled button. */
  sos?: SosEntry;
  /** `sos` and `timer`: the next timed point, as one row under the list or the lead. */
  alsoRow?: CrewMeetingPoint | null;
}

const lead = (kind: FindLead['kind'], main: FindLead['main'], rest: Partial<FindLead> = {}): FindLead => ({
  figure: null,
  unit: null,
  ...rest,
  kind,
  main,
});

/** One filled button for all calls: the first friend with a position, else your own "I'm safe". */
function sosLead(calls: SosEntry[], i: FindLeadInput, alsoRow: CrewMeetingPoint | null): FindLead {
  const placed = calls.find(
    (e) => e.userId !== i.selfUserId && Number.isFinite(e.position?.lat) && Number.isFinite(e.position?.lng),
  );
  if (placed) return lead('sos', 'guide', { sos: placed, alsoRow });
  const own = calls.find((e) => e.userId === i.selfUserId);
  return own ? lead('sos', 'safe', { sos: own, alsoRow }) : lead('sos', null, { sos: calls[0], alsoRow });
}

/** The next point of a list, by the rule of the Now page. `atMs` is null for a point without a time. */
function nextPoint(
  meetingPoints: ReadonlyArray<CrewMeetingPoint>,
  { days, nowMs, timeZone }: FindLeadInput,
): { point: CrewMeetingPoint; atMs: number | null } | null {
  const meet = selectActiveMeet({ meetingPoints, crew: null, days, nowMs, timeZone });
  const point = meetingPoints.find((p) => p.id === meet?.id);
  return meet && point ? { point, atMs: meet.atMs } : null;
}

function pointCoord(point: CrewMeetingPoint): Coord | null {
  return extractMeetingPointPins([point])[0] ?? null;
}

function meetLead(point: CrewMeetingPoint, atMs: number, { viewer, nowMs, timeZone }: FindLeadInput): FindLead {
  // From half a day away the clock alone is not enough, so the figure has the weekday and nothing counts down.
  const soon = startsInIsRelative(atMs, nowMs);
  const coord = pointCoord(point);
  const walk = walkMinutesTo(viewer, coord, nowMs);
  // The last minute stays "in 1 min": it is "now" only from the time itself.
  const when = atMs <= nowMs ? 'now' : soon ? fmtStartsIn(Math.max(atMs, nowMs + 60_000), nowMs, timeZone) : null;
  return lead('meet', coord ? 'guide' : 'coming', {
    figure: soon ? fmtZonedClock(atMs, timeZone) : fmtStartsIn(atMs, nowMs, timeZone),
    unit: [when, walk === null ? null : walkWords(walk)].filter(Boolean).join(', ') || null,
    point,
    atMs,
  });
}

/** `12 days` and `Thu, Dec 24` while the first day is more than 24 hours away, else null. */
function farStart({ days, nowMs, timeZone }: FindLeadInput): { lead?: string; title: string } | null {
  // Without the sets the start is midnight of the first day, so the count is in whole dates.
  const { startsAt } = selectNowNext({ sets: [], days, nowMs, timeZone });
  return startsAt !== null && startsAt - nowMs > 86_400_000 ? festivalStartCopy(startsAt, false, nowMs, timeZone) : null;
}

/** What leads Find. The first case that is true wins, in this order. */
export function findLead(i: FindLeadInput): FindLead {
  const next = nextPoint(i.meetingPoints, i);
  const timed = next && next.atMs !== null ? { point: next.point, atMs: next.atMs } : null;
  const alsoRow = timed?.point ?? null;

  const calls = sosOrder(i.sos, i.selfUserId);
  if (calls.length > 0) return sosLead(calls, i, alsoRow);

  if (i.checkin) {
    const atMs = Date.parse(i.checkin.dueAt);
    // No figure once the time is over: the crew was told, and "I'm OK" stays.
    const figure = atMs > i.nowMs ? `${formatCountdown(atMs - i.nowMs)} left` : null;
    return lead('timer', 'ok', { figure, atMs, alsoRow });
  }

  if (i.ended) return lead('over', i.hasWrap ? 'wrap' : null);

  const start = farStart(i);
  if (start) return lead('before', 'add-point', { figure: `in ${start.lead}`, unit: start.title });

  // Exactly one: a list that has not loaded must not read as "only you".
  if (i.memberCount === 1) return lead('solo', 'share-invite');

  if (timed) return meetLead(timed.point, timed.atMs, i);

  const emergency = nextPoint(i.meetingPoints.filter((p) => meetingPointKind(p.type).type === 'emergency'), i);
  if (emergency) {
    const coord = pointCoord(emergency.point);
    const walk = walkMinutesTo(i.viewer, coord, i.nowMs);
    return lead('emergency', coord ? 'guide' : 'add-point', {
      figure: walk === null ? null : walkWords(walk),
      point: emergency.point,
    });
  }

  return lead('none', 'add-point');
}

/* ---------- Plan and Crew plan ---------- */

export interface PlanLeadInput {
  polls: ReadonlyArray<CrewPoll>;
  /** From crewProfilesFor(): one profile for each member, yours too. */
  profiles: ReadonlyArray<Profile>;
  /** Sets, days and zone of the crew's own festival (festivalForCrew), else none. */
  sets: ReadonlyArray<FestivalSet>;
  days: ReadonlyArray<FestivalDay>;
  timeZone?: string;
  selfUserId: string;
  blockedUserIds: ReadonlyArray<string>;
  /** From useFestivalEnded(crew): over or archived. Nobody asks, adds or votes then. */
  ended: boolean;
  nowMs: number;
}

/** The next set of today that a crewmate picked. `names` and `memberIds` (profile ids) are its pickers without you. */
export interface NextSetLead extends SlotGroup {
  kind: 'set';
  startMs: number;
  endMs: number;
  /** `in 19 min`, `starting now`, or `Sat 8:00 PM` from 12 hours on: the words of `fmtStartsIn`, as on Now & Next. */
  figure: string;
  /** You picked it too: "In your picks", and no button. */
  mine: boolean;
  main: 'add-pick' | null;
}

export type PlanLead =
  /** `voted` people have answered. A tap on an answer votes, so there is no filled button. */
  | { kind: 'poll'; poll: CrewPoll; voted: number; endsAtMs: number | null; main: null }
  | NextSetLead
  /** `main` is null while the crew has as many open polls as it may have. */
  | { kind: 'ask'; main: 'ask' | null }
  | { kind: 'none'; main: null };

const pollEndMs = (poll: CrewPoll): number => (poll.closes_at ? Date.parse(poll.closes_at) || Infinity : Infinity);

/** The open poll that waits for your answer: the one that ends first; without an end time, the oldest. */
function waitingPoll(i: PlanLeadInput): CrewPoll | null {
  const waiting = splitPolls([...i.polls], i.nowMs).open.filter(
    // Nobody can vote on a poll that the server does not have yet.
    (p) => !isPending(p) && !isInFlight(p) && !i.blockedUserIds.includes(p.created_by) && tallyPoll(p, i.selfUserId).myIndexes.length === 0,
  );
  const [first] = waiting.sort((a, b) => {
    const x = pollEndMs(a);
    const y = pollEndMs(b);
    // Infinity - Infinity is NaN, so compare instead of subtract.
    return x === y ? Date.parse(a.created_at) - Date.parse(b.created_at) : x < y ? -1 : 1;
  });
  return first ?? null;
}

/** The lead of the Crew plan page, and the second lead of Plan. Null when no crewmate picked a set later today. */
export function nextSetLead(i: Omit<PlanLeadInput, 'polls'>): NextSetLead | null {
  const dayEnd = i.ended ? null : logicalDayEndAt(i.days, i.nowMs, i.timeZone);
  if (dayEnd === null) return null;
  const others = i.profiles.filter((p) => p.userId !== i.selfUserId && !i.blockedUserIds.includes(p.userId));
  const [slot] = buildSlots([...i.sets], [...i.days], others, i.nowMs, 1, i.timeZone);
  if (!slot || slot.startMs >= dayEnd) return null;
  // The set most of them picked. The sort keeps the order of an equal count, which has the strongest pick first.
  const [group] = groupSlotPicks(slot.picks).sort((a, b) => b.names.length - a.names.length);
  const bounds = group && getSetTimeBounds(group.set, i.days, i.timeZone);
  if (!group || !bounds) return null;
  const mine = i.profiles.some((p) => p.userId === i.selfUserId && group.set.id in (p.picks ?? {}));
  return {
    ...group,
    kind: 'set',
    startMs: slot.startMs,
    endMs: bounds.endMs,
    figure: fmtStartsIn(slot.startMs, i.nowMs, i.timeZone),
    mine,
    main: mine ? null : 'add-pick',
  };
}

/** What leads Plan: a poll that waits for you, else the next set of the crew, else "Ask your crew". */
export function planLead(i: PlanLeadInput): PlanLead {
  if (i.ended) return { kind: 'none', main: null };
  const poll = waitingPoll(i);
  if (poll) {
    const endsAtMs = pollEndMs(poll);
    return {
      kind: 'poll',
      poll,
      voted: tallyPoll(poll, i.selfUserId).voterCount,
      endsAtMs: Number.isFinite(endsAtMs) ? endsAtMs : null,
      main: null,
    };
  }
  return nextSetLead(i) ?? { kind: 'ask', main: openPollState([...i.polls], i.nowMs).atCap ? null : 'ask' };
}

/* ---------- Money ---------- */

export interface MoneyLeadInput {
  /** The settlement plan of the crew: balances, payments and the one currency. Call this only once it has loaded. */
  plan: CrewSettlementPlan;
  /**
   * Every payment row the page knows, with the ones saved on this device that are not sent. Other rows are ignored.
   * Pass each payment once: the same payment as a queued row and as a server row counts twice.
   */
  payments: ReadonlyArray<CrewExpense>;
  selfUserId: string;
  /** From useFestivalReadOnly(): archived. After a festival that is only over, people still settle up. */
  readOnly: boolean;
}

export interface MoneyLead {
  kind: 'owe' | 'waiting' | 'owed' | 'even';
  /** Always positive, whole cents. 0 when even. */
  cents: number;
  /** `cents` in the crew's currency. Null when even. */
  figure: string | null;
  /** The one person you owe or paid. Null when they are several, and for `owed` and `even`. */
  person: { userId: string; name: string } | null;
  /** `owe`: your open payments. */
  settlements: CrewSettlement[];
  /**
   * `waiting`: your payments that nobody has confirmed. `disputed_at`: they say it has not arrived. isPending(): not
   * sent, or refused by the server; rowSyncState() tells which, so check it before you write "You said you paid".
   */
  payments: CrewExpense[];
  /** pay: the first of payOptionsFor(). paid: "I've paid". add-expense: "Add expense". */
  main: 'pay' | 'paid' | 'add-expense' | null;
  readOnly: boolean;
}

/** Your payments that still wait for the other person. Someone who left the crew cannot answer, so theirs do not wait. */
function unconfirmedPayments({ plan, payments, selfUserId }: MoneyLeadInput): CrewExpense[] {
  const members = new Set(plan.balances.map((b) => b.userId));
  return settlementPayments([...payments]).filter(
    (p) => p.paid_by === selfUserId && !p.confirmed_at && members.has(p.split_with[0] ?? ''),
  );
}

/** What leads Money: what you owe, else what you paid and they must confirm, else what you are owed, else even. */
export function moneyLead(i: MoneyLeadInput): MoneyLead {
  const { plan, selfUserId, readOnly } = i;
  const currency = plan.currency ?? 'USD';
  const answer = (kind: MoneyLead['kind'], cents: number, main: MoneyLead['main'], rest: Partial<MoneyLead> = {}): MoneyLead => ({
    person: null,
    settlements: [],
    payments: [],
    ...rest,
    kind,
    cents,
    figure: kind === 'even' ? null : formatCents(cents, currency),
    main: readOnly ? null : main,
    readOnly,
  });

  const open = myPayments(plan.settlements, selfUserId).filter(
    (s) => !isPaymentWaiting([...i.payments], selfUserId, s.toUserId),
  );
  if (open.length > 0) {
    const only = open.length === 1 ? open[0]! : null;
    return answer(
      'owe',
      open.reduce((sum, s) => sum + s.amountCents, 0),
      only && (payOptionsFor(only, currency).length > 0 ? 'pay' : 'paid'),
      { settlements: open, person: only && { userId: only.toUserId, name: only.toName } },
    );
  }

  const payments = unconfirmedPayments(i);
  if (payments.length > 0) {
    const payees = new Set(payments.map((p) => p.split_with[0]));
    const payee = payees.size === 1 ? plan.balances.find((b) => payees.has(b.userId)) : undefined;
    return answer('waiting', payments.reduce((sum, p) => sum + toCents(p.amount), 0), null, {
      payments,
      person: payee ? { userId: payee.userId, name: payee.username } : null,
    });
  }

  const balance = myBalance(plan.balances, selfUserId);
  return balance > 0 && hasUnsettledBalance(balance)
    ? answer('owed', toCents(balance), 'add-expense')
    : answer('even', 0, 'add-expense');
}
