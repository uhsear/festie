// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Seeds the throwaway runner database for android-store-shots.yml: the fictional demo festival
 * (seed-demo-festival.ts) placed around a capture moment, plus one signed-in demo account.
 * Run it with the backend up:
 *
 *   SEED_DATABASE_URL=postgresql://.../name_staging SHOTS_API_ORIGIN=http://127.0.0.1:4000 \
 *   SHOTS_USERNAME=demo_riley SHOTS_PASSWORD=... \
 *     node --import tsx/esm scripts/staging/seed-store-shots-android.ts [--now <ISO instant>]
 *
 * --now is the moment the capture happens (default: the current time). The hero set, a Must pick
 * of the demo account, starts 10 to 15 minutes before it, so the capture shows it early in its run.
 * The demo day must not cross midnight, so the script moves the festival to a time zone where the
 * capture moment falls in the afternoon or evening. It prints that zone; the workflow gives the
 * emulator the same zone, so the app shows festival time with no zone label.
 *
 * The account part follows scripts/staging/seed-store-shots-account.ts on chore/ios-store-shots.
 * shortcut: two account seeds exist until both branches land, merge them into one script then.
 * It fails closed on the same _staging database-name rule as the demo seed.
 */

import { Pool } from 'pg';
import { TODAY, assertStagingDatabase, localNow, seedDemo } from './seed-demo-festival';

const FESTIVALS = ['demo-moonlit-orchard', 'demo-hush-harbor'];
const FESTIVAL = FESTIVALS[0]!;
const CREW = 'demo-crew-orchard';
const PROFILE = 'demo-profile-shots';
const HERO = 'Marsh Choir Collective';
// The hero and Nova Lemonade are both Must picks and overlap by 30 minutes: that is the clash.
const PICKS: Record<string, string> = {
  [HERO]: 'must',
  'Nova Lemonade': 'must',
  'Mango Telescope': 'want-to-see',
  'Orbit Kitchen': 'want-to-see',
  'Static Orchard': 'maybe',
  'Brass Cathedral': 'want-to-see',
};

/** The hero starts 30 minutes before the seed's "now", so this puts its start 10 to 15 minutes before the capture. */
const SEED_LEAD_MIN = 20;
/** The demo day needs 210 minutes before and 190 minutes after the seed's "now" inside one calendar day. */
const EARLIEST_MIN = 3 * 60 + 35;
const LATEST_MIN = 20 * 60 + 45;
const TARGET_MIN = 18 * 60;
// One zone per few hours of offset, so some zone is always inside the window.
const ZONES = ['America/New_York', 'America/Los_Angeles', 'Pacific/Honolulu', 'Pacific/Auckland', 'Asia/Tokyo', 'Asia/Kolkata', 'Europe/London', 'America/Sao_Paulo'];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const wallAsUtc = (w: { date: string; minute: number }) => Date.parse(`${w.date}T00:00:00Z`) + w.minute * 60_000;

/**
 * Picks the festival time zone for a capture moment and the instant to hand to seedDemo.
 * seedDemo reads its "now" as a New York wall clock, so `seedNow` is the instant whose New York
 * wall clock equals the chosen zone's wall clock 20 minutes after the capture.
 */
export function planCapture(capture: Date): { timeZone: string; seedNow: Date; date: string; minute: number } {
  const lead = new Date(capture.getTime() + SEED_LEAD_MIN * 60_000);
  const choice = ZONES.map((timeZone) => ({ timeZone, ...localNow(lead, timeZone) }))
    .filter((z) => z.minute >= EARLIEST_MIN && z.minute <= LATEST_MIN)
    .sort((a, b) => Math.abs(a.minute - TARGET_MIN) - Math.abs(b.minute - TARGET_MIN))[0];
  if (!choice) throw new Error(`No time zone puts ${capture.toISOString()} inside the demo day window. Add a zone to ZONES.`);
  const wall = wallAsUtc(choice);
  let seedNow = new Date(wall);
  // Two passes settle the New York offset, including across a daylight-saving change.
  for (let i = 0; i < 2; i++) seedNow = new Date(seedNow.getTime() - (wallAsUtc(localNow(seedNow)) - wall));
  if (wallAsUtc(localNow(seedNow)) !== wall) throw new Error(`New York has no wall clock ${choice.date} minute ${choice.minute}. Pass a --now one hour later.`);
  return { ...choice, seedNow };
}

function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}.`);
  return value;
}

function captureMoment(args: string[]): Date {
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
  const capture = captureMoment(process.argv.slice(2));
  const databaseUrl = need('SEED_DATABASE_URL');
  assertStagingDatabase(databaseUrl);
  const origin = need('SHOTS_API_ORIGIN').replace(/\/+$/, '');
  const username = need('SHOTS_USERNAME');
  const password = need('SHOTS_PASSWORD');
  const plan = planCapture(capture);

  // Glass Heron would still be playing and sit above the hero card. End it before the capture.
  const heron = TODAY.find((s) => s[1] === 'Glass Heron');
  if (!heron) throw new Error('The demo seed has no "Glass Heron" set. Update this script to the renamed lineup.');
  heron[2] = -110;
  heron[3] = -40;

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
    await pool.query(
      `INSERT INTO crew_meeting_points (id, crew_id, created_by, label, location, type, meet_at, latitude, longitude, active, created_at, updated_at)
       VALUES ('demo-mp-orchard', $1, 'demo-user-ava', 'The big oak', 'North path, past the lemonade cart', 'during', now() + interval '2 hours', 42.0308, -93.6319, TRUE, now(), now())`,
      [CREW],
    );
    process.stdout.write(JSON.stringify({ timeZone: plan.timeZone, date: plan.date, seedMinute: plan.minute, hero: `${FESTIVAL}-${slug(HERO)}`, picks: Object.keys(picks).length }) + '\n');
  } finally {
    await pool.end();
  }
}

// Run only as a script, so a test can import planCapture without opening a connection.
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop()!)) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
