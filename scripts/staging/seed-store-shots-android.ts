// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Seeds the throwaway runner database for android-store-shots.yml: the fictional demo festival
 * (seed-demo-festival.ts) placed around a capture moment, plus one signed-in demo account.
 * Run it with the backend up:
 *
 *   SEED_DATABASE_URL=postgresql://.../name_staging SHOTS_API_ORIGIN=http://127.0.0.1:4000 \
 *   SHOTS_USERNAME=Riley SHOTS_PASSWORD=... \
 *     node --import tsx/esm scripts/staging/seed-store-shots-android.ts [--now <ISO instant>]
 *
 * Every frame shows 9:41 PM festival time, so the status bar clock and the app agree. The script
 * takes the last moment at or before --now (default: the current time) that read 9:41 PM in some
 * time zone, gives the festival that zone, and prints the zone and the device clock value. The
 * capture script sets the emulator to that zone and puts its clock back to 9:41 PM before each
 * frame. The device clock is then at most one hour behind the server and never ahead of it.
 * The hero set, a Must pick of the demo account, runs 9:30 PM to 10:45 PM: early in its run.
 *
 * ios-store-shots.yml uses it too: a simulator cannot set its clock, so that workflow passes a
 * future 9:41 slot as --now and waits for it.
 * It fails closed on the same _staging database-name rule as the demo seed.
 */

import { Pool } from 'pg';
import { MEETING_POINT, STAGES, TODAY, assertStagingDatabase, joinPastFestival, localNow, seedDemo } from './seed-demo-festival';
import { buildLeaveAtPlan } from '../../packages/shared/src/utils/leaveAtPlan';
import { hashPassword } from '../../lib/crypto-auth';

const FESTIVALS = ['demo-moonlit-orchard', 'demo-hush-harbor', 'demo-parkade-weekender'];
const FESTIVAL = FESTIVALS[0]!;
const CREW = 'demo-crew-orchard';
const PROFILE = 'demo-profile-shots';
const HERO = 'Ninth Floor Collective';
const CLASH = 'Cobalt Pantry';
// The hero and Cobalt Pantry are both Must picks and overlap by 30 minutes. No other pick
// overlaps either of them, so the app shows exactly one clash.
const PICKS: Record<string, string> = {
  [HERO]: 'must',
  [CLASH]: 'must',
  'Quiet Anvil': 'want-to-see',
  'Brass Cathedral': 'want-to-see',
  'The Slow Elevators': 'maybe',
};

/** The festival-local minute of every frame: 9:41 PM. */
const CAPTURE_MIN = 21 * 60 + 41;
/** The seed's "now" in festival-local minutes. The hero starts 30 minutes before it, at 9:30 PM. */
const SEED_MIN = 22 * 60;
/** The last offset from the seed's "now" a set may end at (11:55 PM), so the demo day stays inside one calendar day. */
const LAST_END_OFFSET = 115;
// One zone per whole-hour offset from UTC-11 to UTC+12, none with daylight saving.
const ZONES = [
  'Pacific/Pago_Pago', 'Pacific/Honolulu', 'Pacific/Gambier', 'Pacific/Pitcairn', 'America/Phoenix', 'America/Costa_Rica',
  'America/Bogota', 'America/Puerto_Rico', 'America/Argentina/Buenos_Aires', 'Atlantic/South_Georgia', 'Atlantic/Cape_Verde',
  'Atlantic/Reykjavik', 'Africa/Lagos', 'Africa/Johannesburg', 'Europe/Istanbul', 'Asia/Dubai', 'Asia/Karachi', 'Asia/Dhaka',
  'Asia/Bangkok', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Brisbane', 'Pacific/Noumea', 'Pacific/Tarawa',
];

// The capture device stands at the hero's stage, as "lng lat" for the emulator's `geo fix`.
const DEVICE_FIX = `${STAGES[0]!.longitude} ${STAGES[0]!.latitude}`;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const wallAsUtc = (date: string, minute: number) => Date.parse(`${date}T00:00:00Z`) + minute * 60_000;

/** The calendar date and exact minute of the day in a zone. */
function wallClock(at: Date, timeZone: string): { date: string; minute: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

/**
 * Plans a capture: the last instant at or before `before` that reads 9:41 PM in one of ZONES.
 * `seedNow` is the instant to hand to seedDemo, which reads its "now" as a New York wall clock:
 * the instant whose New York wall clock is 10:00 PM on the festival date.
 * `deviceClock` is the 9:41 PM value for `adb shell date` (MMDDhhmmYYYY.ss) in the festival zone.
 */
export function planCapture(before: Date): { timeZone: string; capture: Date; date: string; seedNow: Date; deviceClock: string } {
  const capture = new Date(Math.floor(before.getTime() / 60_000) * 60_000);
  while (capture.getUTCMinutes() !== CAPTURE_MIN % 60) capture.setTime(capture.getTime() - 60_000);
  const timeZone = ZONES.find((zone) => wallClock(capture, zone).minute === CAPTURE_MIN);
  if (!timeZone) throw new Error(`No zone in ZONES reads 9:41 PM at ${capture.toISOString()}. Add a zone with that UTC offset.`);
  const { date } = wallClock(capture, timeZone);
  const wall = wallAsUtc(date, SEED_MIN);
  let seedNow = new Date(wall);
  // Two passes settle the New York offset, including across a daylight-saving change.
  for (let i = 0; i < 2; i++) {
    const ny = localNow(seedNow);
    seedNow = new Date(seedNow.getTime() - (wallAsUtc(ny.date, ny.minute) - wall));
  }
  const [year, month, day] = date.split('-');
  return { timeZone, capture, date, seedNow, deviceClock: `${month}${day}2141${year}.00` };
}

/** Reshapes the demo day in place so 9:41 PM shows the hero first and no set runs past midnight. */
export function fitDemoDay(today: [string, string, number, number][]): void {
  // Glass Heron would still be playing and sit above the hero card. End it before the capture.
  const heron = today.find((s) => s[1] === 'Glass Heron');
  if (!heron) throw new Error('The demo seed has no "Glass Heron" set. Update this script to the renamed lineup.');
  heron[2] = -110;
  heron[3] = -40;
  // The demo day runs 190 minutes past 10:00 PM. Drop its last set and end the others by 11:55 PM.
  const lastSet = today.findIndex((s) => s[1] === 'Late Bus Home');
  if (lastSet >= 0) today.splice(lastSet, 1);
  for (const set of today) set[3] = Math.min(set[3], LAST_END_OFFSET);
  // The offline frame changes the Quiet Anvil pick. It starts when Cobalt Pantry ends, so it adds
  // no clash, and Dust Ballet follows it, so its card is whole when the 11 PM hour is at the top.
  const move = (artist: string, start: number) => {
    const set = today.find((s) => s[1] === artist);
    if (!set) throw new Error(`The demo seed has no "${artist}" set. Update this script to the renamed lineup.`);
    set[2] = start;
  };
  move('Quiet Anvil', 80);
  move('Dust Ballet', 85);
}

/**
 * The numbers the store captions quote (scripts/store-media/check-media.mjs gives the shape), from
 * the same rule the app uses, with the walk measured between the seed's stage pins. `walkEstimated`
 * is true when a stage has no pin: the app then assumes a 5 minute walk, and the plan accepts the
 * leave-at caption only for a measured walk.
 */
export function captionFacts(today: [string, string, number, number][], date: string, timeZone: string) {
  const pad = (n: number) => String(n).padStart(2, '0');
  const hhmm = (offset: number) => `${pad(Math.floor((SEED_MIN + offset) / 60))}:${pad((SEED_MIN + offset) % 60)}`;
  const [a, b] = [HERO, CLASH].map((artist) => {
    const row = today.find((s) => s[1] === artist);
    if (!row) throw new Error(`The demo seed has no "${artist}" set. Update this script to the renamed lineup.`);
    return { id: slug(artist), stageId: row[0], startTime: hhmm(row[2]), endTime: hhmm(row[3]), dayIndex: 0, from: row[2], to: row[3] };
  });
  const clashMinutes = Math.min(a!.to, b!.to) - Math.max(a!.from, b!.from);
  // nowMs 0: the caption quotes the plan as it reads before either set starts.
  const plan = buildLeaveAtPlan({ a: a as never, b: b as never, days: [{ date }] as never, timeZone, stages: STAGES as never, priorityA: 'must', priorityB: 'must', nowMs: 0 });
  if (plan?.kind !== 'plan') throw new Error(`"${HERO}" and "${CLASH}" give no leave-at plan. Check their times in the demo seed.`);
  return { clashMinutes, leaveAt: plan.leaveAtLabel, walkEstimated: plan.walkEstimated };
}

function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}.`);
  return value;
}

function latestMoment(args: string[]): Date {
  if (args.length === 0) return new Date();
  if (args.length !== 2 || args[0] !== '--now') throw new Error('The only flag is --now <ISO instant>, for example --now 2026-11-30T23:10:00Z.');
  const at = new Date(args[1]!);
  if (Number.isNaN(at.getTime())) throw new Error(`--now "${args[1]}" is not a date. Use an ISO instant such as 2026-11-30T23:10:00Z.`);
  return at;
}

async function register(origin: string, username: string, password: string): Promise<void> {
  const res = await fetch(`${origin}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-festie-client': 'native' },
    body: JSON.stringify({ username, password, email: `${username}@example.invalid`, dateOfBirth: '1990-01-15', tosAccepted: true }),
  });
  if (res.status !== 201) throw new Error(`Register failed with ${res.status}: ${await res.text()}`);
}

async function main() {
  const before = latestMoment(process.argv.slice(2));
  const databaseUrl = need('SEED_DATABASE_URL');
  assertStagingDatabase(databaseUrl);
  const origin = need('SHOTS_API_ORIGIN').replace(/\/+$/, '');
  const username = need('SHOTS_USERNAME');
  const password = need('SHOTS_PASSWORD');
  const plan = planCapture(before);
  fitDemoDay(TODAY);

  const pool = new Pool({ connectionString: databaseUrl });
  try {
    await seedDemo(pool, plan.seedNow);
    await pool.query('UPDATE festivals SET time_zone = $1 WHERE id = ANY($2)', [plan.timeZone, FESTIVALS]);
    await register(origin, username, password);
    const { rows } = await pool.query<{ id: string }>('SELECT id FROM users WHERE username = $1', [username]);
    const userId = rows[0]?.id;
    if (!userId) throw new Error(`User "${username}" is missing after register.`);
    const picks = Object.fromEntries(Object.entries(PICKS).map(([artist, priority]) => [`${FESTIVAL}-${slug(artist)}`, priority]));
    await pool.query(
      `INSERT INTO festival_profiles (id, festival_id, user_id, name, picks_json, created_at, updated_at) VALUES ($1, $2, $3, 'Riley', $4::jsonb, now(), now())`,
      [PROFILE, FESTIVAL, userId, JSON.stringify(picks)],
    );
    for (const [setId, priority] of Object.entries(picks)) {
      await pool.query('INSERT INTO festival_profile_picks (profile_id, set_id, priority) VALUES ($1, $2, $3)', [PROFILE, setId, priority]);
    }
    await pool.query(`INSERT INTO crew_members (crew_id, user_id, role) VALUES ($1, $2, 'member')`, [CREW, userId]);
    // The demo seed made the meeting point. Move its time to 11:00 PM festival time.
    await pool.query('UPDATE crew_meeting_points SET meet_at = $2 WHERE id = $1', [MEETING_POINT.id, new Date(plan.capture.getTime() + 79 * 60_000)]);
    // The ended festival, so the account's Wrap has numbers.
    await joinPastFestival(pool, userId, 'Riley');
    // The crew members get the account's password, so crewFixes (below) can post their map dots.
    await pool.query(`UPDATE users SET password_hash = $1 WHERE id LIKE 'demo-user-%'`, [await hashPassword(password)]);
    // The crew plan shows a Home Base, not its empty state.
    await pool.query(`UPDATE crews SET home_base_location = 'Camp 14, by the blue flag', home_base_time = '01:00', home_base_updated_at = now() WHERE id = $1`, [CREW]);
    // The demo account joins the seeded expense, so the Money tab shows a balance to settle.
    await pool.query(`UPDATE crew_expenses SET split_with = split_with || $2::jsonb WHERE id = 'demo-expense-ice' AND crew_id = $1`, [CREW, JSON.stringify([userId])]);
    process.stdout.write(
      JSON.stringify({ timeZone: plan.timeZone, deviceClock: plan.deviceClock, capture: plan.capture.toISOString(), hero: `${FESTIVAL}-${slug(HERO)}`, deviceFix: DEVICE_FIX, picks: Object.keys(picks).length, facts: captionFacts(TODAY, plan.date, plan.timeZone) }) + '\n',
    );
  } finally {
    await pool.end();
  }
}

// Run only as a script, so a test can import the pure helpers without opening a connection.
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop()!)) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
