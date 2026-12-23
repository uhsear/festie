// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * A fictional demo festival for staging, used for store screenshots, previews and design checks.
 * Every festival, stage, artist and person in it is invented, so no capture of it shows a real
 * artist or festival name.
 *
 *   SEED_DATABASE_URL=postgresql://.../name_staging \
 *     node --import tsx/esm scripts/staging/seed-demo-festival.ts [--remove]
 *
 * It creates two festivals:
 *   demo-moonlit-orchard  Today's sets are placed around the moment you run the script, so one
 *                         capture shows ended, live, imminent and later sets, plus a clash. It also
 *                         gets five crew members with picks, one poll and one expense.
 *   demo-hush-harbor      Stages and sets with no times, for the unannounced-schedule state.
 * It also creates demo-parkade-weekender, which ended a week ago: picks, caught marks, ratings and
 * a crew, so the Wrap screen shows real numbers. Open it with festie://wrap?festival=<id>.
 * The main festival has a site map (stage pins, amenities, a grounds zone). Its crew has five
 * members, a meeting point and last-known positions. Live crew dots are not database rows: post
 * CREW_FIXES to POST /api/v1/crews/:crewId/live-location as each member while the capture runs.
 * A rerun deletes the demo rows first and rebuilds them, so the times move to the new "now".
 * SEED_TIME_ZONE (optional, default America/New_York) sets the festival time zone.
 * SEED_NOW_SHIFT_MINUTES (optional) moves the demo clock that many minutes ahead.
 * --remove deletes the demo rows and nothing else. Demo accounts have no password: sign in to a
 * staging web or app build by setting one on staging only, never through the production site.
 *
 * It fails closed: the URL comes only from SEED_DATABASE_URL (never DATABASE_URL), the database
 * name must end in _staging, and the production database is refused by name. The guard runs before any
 * connection opens.
 */

import { Client, Pool, type PoolClient } from 'pg';

const PRODUCTION_DATABASE = 'festival_planner'; // secret-scan: allow names the guarded production database on purpose
// SEED_TIME_ZONE lets a capture run at any hour pick a zone whose local day is mid-afternoon.
const TIME_ZONE = process.env.SEED_TIME_ZONE || 'America/New_York';
const FESTIVALS = ['demo-moonlit-orchard', 'demo-hush-harbor'];
const MAIN = FESTIVALS[0]!;
const HUSH = FESTIVALS[1]!;
const USER_PREFIX = 'demo-user-';
const PAST = 'demo-parkade-weekender';
const CREW = 'demo-crew-orchard';
const PAST_CREW = 'demo-crew-parkade';

/** The database name the way pg reads it, so the guard and the connection cannot disagree. */
function databaseName(databaseUrl: string): string {
  try {
    const { protocol } = new URL(databaseUrl);
    if (protocol !== 'postgres:' && protocol !== 'postgresql:') return '';
    return new Client({ connectionString: databaseUrl }).database ?? '';
  } catch {
    return '';
  }
}

/** The one seed guard. Only a script whose rows are safe in a test database may allow 'test' as well. */
export function assertSeedDatabase(databaseUrl: string, kinds: ('staging' | 'test')[] = ['staging']): void {
  const name = databaseName(databaseUrl);
  const suffixes = kinds.map((kind) => `_${kind}`);
  if (name === PRODUCTION_DATABASE) {
    throw new Error(`Refusing to seed "${PRODUCTION_DATABASE}": that is the production database. Use a ${suffixes.join(' or ')} database.`);
  }
  if (!suffixes.some((suffix) => name.endsWith(suffix))) {
    throw new Error(
      `Refusing to seed database "${name}": the name must end in ${suffixes.join(' or ')}. Point SEED_DATABASE_URL at the ${kinds.join(' or ')} database.`,
    );
  }
}

export function assertStagingDatabase(databaseUrl: string): void {
  assertSeedDatabase(databaseUrl);
}

type Stage = { id: string; name: string; color: string; latitude?: number; longitude?: number };
type Coord = { latitude: number; longitude: number };

// Open grassland, chosen so the basemap adds no real place name around the pins.
const SITE: Coord = { latitude: 42.15, longitude: -101.2 };

/** A point on the demo site, in metres east and north of its centre. */
function sitePoint(eastM: number, northM: number): Coord {
  const latitude = SITE.latitude + northM / 111_320;
  const longitude = SITE.longitude + eastM / (111_320 * Math.cos((SITE.latitude * Math.PI) / 180));
  return { latitude: Number(latitude.toFixed(6)), longitude: Number(longitude.toFixed(6)) };
}
const lngLat = (eastM: number, northM: number): [number, number] => {
  const p = sitePoint(eastM, northM);
  return [p.longitude, p.latitude];
};

export const STAGES: Stage[] = [
  { id: 'lantern', name: 'Cinder Deck', color: '#e8294f', ...sitePoint(-150, 90) },
  { id: 'moth', name: 'Prism Dome', color: '#8f4ad8', ...sitePoint(140, 110) },
  { id: 'rivet', name: 'Rivet Yard', color: '#1f9d6b', ...sitePoint(-120, -100) },
  { id: 'copper', name: 'Plum Annex', color: '#e08a1e', ...sitePoint(130, -90) },
];

const AMENITIES: [id: string, amenityType: string, label: string, eastM: number, northM: number][] = [
  ['gate', 'entrance', 'Main gate', 0, -170],
  ['food', 'food', 'Food trucks', 60, -10],
  ['water', 'water', 'Water refill', -40, 10],
  ['toilets', 'toilet', 'Toilets', 190, 10],
  ['medical', 'medical', 'First aid', -190, -10],
];

/** The main festival's map_config (FestivalMapConfig): camera bounds, amenity pins and the grounds zone. */
export const MAP_CONFIG = {
  version: 1,
  bounds: [lngLat(-260, -220), lngLat(260, 200)],
  amenities: {
    type: 'FeatureCollection',
    features: AMENITIES.map(([id, amenityType, label, eastM, northM]) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: lngLat(eastM, northM) },
      properties: { id, amenityType, label },
    })),
  },
  zones: {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [[lngLat(-230, -190), lngLat(230, -190), lngLat(230, 170), lngLat(-230, 170), lngLat(-230, -190)]] },
        properties: { id: 'grounds', label: 'Festival grounds' },
      },
    ],
  },
};

/** The crew's meeting point, between the four stages. */
export const MEETING_POINT = { id: 'demo-mp-orchard', label: 'The big oak', location: 'North path, past the lemonade cart', ...sitePoint(0, 40) };

/**
 * Where each crew member stands. Ava is at the Cinder Deck: set the capture device to her point
 * for a measured walk time. The others are at the meeting point, for the live-location driver.
 */
export const CREW_FIXES: Record<string, Coord> = {
  ava: sitePoint(-140, 80),
  ben: sitePoint(6, 44),
  cleo: sitePoint(-5, 36),
  mika: sitePoint(10, 34),
  tomas: sitePoint(-8, 46),
};

// [stage, artist, start offset in minutes from now, end offset]. Today has three live sets, one
// soon, ended sets before them, and Prism Dome's Cobalt Pantry overlapping
// Ninth Floor Collective and Orbit Kitchen so one pick pair clashes.
export const TODAY: [string, string, number, number][] = [
  ['lantern', 'Okapi Weather', -210, -150],
  ['lantern', 'Pocket Comet', -150, -90],
  ['lantern', 'Ninth Floor Collective', -30, 45],
  ['lantern', 'Orbit Kitchen', 60, 130],
  ['moth', 'Hollow Tangerine', -180, -110],
  ['moth', 'Sundial Static', -100, -40],
  ['moth', 'Cobalt Pantry', 15, 80],
  ['moth', 'Quiet Anvil', 95, 160],
  ['rivet', 'Glass Heron', -60, 20],
  ['rivet', 'Mango Telescope', 30, 100],
  ['rivet', 'Late Bus Home', 120, 190],
  ['copper', 'Fern and Foxglove', -90, -30],
  ['copper', 'Fuzzy Meridian', 0, 50],
  ['copper', 'Dust Ballet', 70, 120],
];

const TOMORROW: [string, string, string, string][] = [
  ['lantern', 'Brass Cathedral', '14:00', '15:00'],
  ['moth', 'Lilac Interstate', '16:30', '17:30'],
  ['rivet', 'The Slow Elevators', '19:00', '20:15'],
  ['copper', 'Pale Fox Parade', '21:30', '23:00'],
];

const HUSH_SETS: [string, string][] = [
  ['quay', 'Salt Meadow'],
  ['quay', 'Drift Almanac'],
  ['pier', 'Wren Theory'],
  ['pier', 'Cobalt Bakery'],
];

// Each name is also the username: the expense list and the live map dot show the username.
export const PEOPLE: { key: string; name: string; picks: Record<string, string> }[] = [
  { key: 'ava', name: 'Ava', picks: { 'Ninth Floor Collective': 'must', 'Cobalt Pantry': 'must', 'Glass Heron': 'want-to-see', 'Orbit Kitchen': 'maybe', 'Brass Cathedral': 'want-to-see' } },
  { key: 'ben', name: 'Ben', picks: { 'Cobalt Pantry': 'want-to-see', 'Mango Telescope': 'must', 'Fuzzy Meridian': 'maybe', 'Lilac Interstate': 'want-to-see' } },
  { key: 'cleo', name: 'Cleo', picks: { 'Ninth Floor Collective': 'want-to-see', 'Dust Ballet': 'must', 'Orbit Kitchen': 'want-to-see' } },
  { key: 'mika', name: 'Mika', picks: { 'Ninth Floor Collective': 'must', 'Quiet Anvil': 'want-to-see', 'Pale Fox Parade': 'must' } },
  { key: 'tomas', name: 'Tomas', picks: { 'Fuzzy Meridian': 'must', 'Mango Telescope': 'want-to-see', 'The Slow Elevators': 'maybe' } },
];

const PAST_STAGES: Stage[] = [
  { id: 'lot-c', name: 'Lot C', color: '#e8294f' },
  { id: 'ramp', name: 'The Ramp', color: '#1f9d6b' },
  { id: 'level-2', name: 'Level 2', color: '#8f4ad8' },
];

// [day, stage, artist, start, end]. Room 808 Service and Pilot Lights Out overlap by 15 minutes.
const PAST_SETS: [number, string, string, string, string][] = [
  [0, 'lot-c', 'KOLDRUM', '15:00', '16:00'],
  [0, 'ramp', 'Odalys Brennecke', '16:30', '17:30'],
  [0, 'level-2', 'Tenfold b2b Marrow Club', '18:00', '19:30'],
  [0, 'lot-c', 'Room 808 Service', '20:00', '21:15'],
  [0, 'ramp', 'Pilot Lights Out', '21:00', '22:30'],
  [1, 'level-2', 'Half Day Friday', '14:30', '15:30'],
  [1, 'lot-c', 'DJ Second Cousin', '16:00', '17:00'],
  [1, 'ramp', 'Nine Volt Sermon', '18:00', '19:15'],
  [1, 'level-2', 'Carpool Lane Choir', '20:00', '21:30'],
];

type PastPick = { artist: string; priority: string; caught: boolean; rating?: number; note?: string };

/**
 * The Wrap account's ended festival: 8 picks (5 Must) over 2 days and 3 stages, 7 caught (8.0 hours),
 * 7 rated, 1 clash. Every other crew member gets a subset of it (pastHistory).
 */
export const PAST_HISTORY: PastPick[] = [
  { artist: 'KOLDRUM', priority: 'must', caught: true, rating: 5 },
  { artist: 'Odalys Brennecke', priority: 'want-to-see', caught: true, rating: 4 },
  { artist: 'Tenfold b2b Marrow Club', priority: 'must', caught: true, rating: 5, note: 'The whole crew made it to the front.' },
  { artist: 'Room 808 Service', priority: 'must', caught: true, rating: 4 },
  { artist: 'Pilot Lights Out', priority: 'must', caught: false },
  { artist: 'Half Day Friday', priority: 'maybe', caught: true, rating: 3 },
  { artist: 'DJ Second Cousin', priority: 'want-to-see', caught: true, rating: 4 },
  { artist: 'Nine Volt Sermon', priority: 'must', caught: true, rating: 5 },
];

/** Crew member i's ended-festival history: the first member gets all of it, the others drop every third pick and the note. */
export function pastHistory(i: number): PastPick[] {
  if (i === 0) return PAST_HISTORY;
  return PAST_HISTORY.filter((_, row) => (row + i) % 3 !== 0).map(({ artist, priority, caught, rating }) => ({ artist, priority, caught, rating }));
}

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

/** The festival-local calendar date and minute of the day, rounded down to 5 minutes. */
export function localNow(now: Date, timeZone = TIME_ZONE) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const minute = Number(parts.hour) * 60 + Number(parts.minute);
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minute: minute - (minute % 5) };
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Today's sets as [stage, artist, start, end] in HH:MM. Throws when the window would cross midnight. */
export function todaySchedule(minuteOfDay: number): [string, string, string, string][] {
  const lo = Math.min(...TODAY.map((s) => s[2]));
  const hi = Math.max(...TODAY.map((s) => s[3]));
  if (minuteOfDay + lo < 0 || minuteOfDay + hi > 24 * 60 - 1) {
    throw new Error(
      `The demo day spans ${-lo} minutes before to ${hi} minutes after now, which crosses midnight in ${TIME_ZONE}. Run the script between 03:30 and 20:50 festival-local time.`,
    );
  }
  return TODAY.map(([stage, artist, from, to]) => [stage, artist, hhmm(minuteOfDay + from), hhmm(minuteOfDay + to)]);
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Rows a demo user can create after someone signs in as them. Their user foreign keys are RESTRICT,
// so the users delete fails while any remain. Mirrors the tables lib/db/stores/users.ts clears.
const DEMO_USER_ROWS: [table: string, column: string][] = [
  ['crew_poll_votes', 'user_id'], ['crew_polls', 'created_by'], ['crew_meeting_points', 'created_by'], ['crew_expenses', 'paid_by'],
  ['crew_activity', 'user_id'], ['crew_members', 'user_id'], ['set_ratings', 'user_id'], ['calendar_tokens', 'user_id'],
  ['device_tokens', 'user_id'], ['notification_preferences', 'user_id'], ['notification_log', 'user_id'], ['notification_counts', 'user_id'],
  ['notification_topic_subs', 'user_id'], ['refresh_tokens', 'user_id'], ['user_sessions', 'user_id'], ['login_failures', 'user_id'],
  ['password_reset_tokens', 'user_id'], ['email_verification_tokens', 'user_id'], ['user_roles', 'user_id'],
  ['festival_profiles', 'user_id'], ['crew_member_status', 'user_id'], ['crews', 'created_by'],
];

async function deleteDemoRows(db: Pick<PoolClient, 'query'>): Promise<void> {
  const crews = `SELECT id FROM crews WHERE festival_id = ANY($1)`;
  const del = (sql: string) => db.query(sql, [[...FESTIVALS, PAST]]);
  await del(`DELETE FROM crew_poll_votes WHERE poll_id IN (SELECT id FROM crew_polls WHERE crew_id IN (${crews}))`);
  for (const table of ['crew_polls', 'crew_expenses', 'crew_members']) await del(`DELETE FROM ${table} WHERE crew_id IN (${crews})`);
  await del('DELETE FROM crews WHERE festival_id = ANY($1)');
  await del('DELETE FROM festival_profiles WHERE festival_id = ANY($1)'); // cascades picks and notes
  for (const table of ['festival_sets', 'festival_days', 'festival_stages']) await del(`DELETE FROM ${table} WHERE festival_id = ANY($1)`);
  await del('DELETE FROM festivals WHERE id = ANY($1)');
  for (const [table, column] of DEMO_USER_ROWS) await db.query(`DELETE FROM ${table} WHERE ${column} LIKE $1`, [`${USER_PREFIX}%`]);
  await db.query('DELETE FROM users WHERE id LIKE $1', [`${USER_PREFIX}%`]);
}

/** Deletes every demo row in one transaction, so a failure leaves the demo as it was. */
export async function removeDemo(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await deleteDemoRows(client);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function insertFestival(
  client: PoolClient,
  id: string,
  name: string,
  stages: Stage[],
  days: { label: string; date: string }[],
  mapConfig: object | null = null,
) {
  await client.query(
    `
  INSERT INTO
    festivals (
      id,
      name,
      location,
      created_at,
      updated_at,
      edited_at,
      b2b_separator,
      time_zone,
      published_at,
      lineup,
      latitude,
      longitude,
      map_config
    )
  VALUES
    (
      $1,
      $2,
      'Fictional Fields',
      now(),
      now(),
      now(),
      'b2b',
      $3,
      now(),
      '[]'::jsonb,
      $4,
      $5,
      $6::jsonb
    )
`,
    [id, name, TIME_ZONE, mapConfig ? SITE.latitude : null, mapConfig ? SITE.longitude : null, mapConfig ? JSON.stringify(mapConfig) : null],
  );
  for (const [i, s] of stages.entries()) {
    await client.query('INSERT INTO festival_stages (festival_id, id, name, color, sort_order, latitude, longitude) VALUES ($1, $2, $3, $4, $5, $6, $7)', [
      id,
      `${id}-${s.id}`,
      s.name,
      s.color,
      i,
      s.latitude ?? null,
      s.longitude ?? null,
    ]);
  }
  for (const [i, d] of days.entries()) {
    await client.query('INSERT INTO festival_days (festival_id, day_index, label, date) VALUES ($1, $2, $3, $4)', [id, i, d.label, d.date]);
  }
}

async function insertSet(client: PoolClient, festival: string, day: number, order: number, stage: string, artist: string, start: string | null, end: string | null): Promise<string> {
  const id = `${festival}-${slug(artist)}`;
  await client.query(
    `
  INSERT INTO
    festival_sets (
      id,
      festival_id,
      day_index,
      artist,
      stage_id,
      start_time,
      end_time,
      sort_order,
      artists
    )
  VALUES
    ($1, $2, $3, $4, $5, $6, $7, $8, '[]'::jsonb)
`,
    [id, festival, day, artist, `${festival}-${stage}`, start, end, order],
  );
  return id;
}

async function seedPeople(client: PoolClient, setIds: Record<string, string>) {
  // The demo rows are gone by now, so any holder of one of these usernames is a real account.
  const taken = await client.query('SELECT username FROM users WHERE lower(username) = ANY($1)', [PEOPLE.map((p) => p.name.toLowerCase())]);
  if (taken.rows.length > 0) {
    throw new Error(`The username "${taken.rows[0].username}" belongs to an account that is not a demo account. Rename that person in PEOPLE, or seed a database without that account.`);
  }
  for (const p of PEOPLE) {
    const user = `${USER_PREFIX}${p.key}`;
    await client.query(`INSERT INTO users (id, username, display_name, created_at) VALUES ($1, $2, $3, now())`, [user, p.name, p.name]);
    const picks = Object.fromEntries(Object.entries(p.picks).map(([artist, priority]) => [setIds[artist]!, priority]));
    await client.query(
      `INSERT INTO festival_profiles (id, festival_id, user_id, name, picks_json, created_at, updated_at) VALUES ($1, $2, $3, $4, $5::jsonb, now(), now())`,
      [`demo-profile-${p.key}`, MAIN, user, p.name, JSON.stringify(picks)],
    );
    for (const [setId, priority] of Object.entries(picks)) {
      await client.query('INSERT INTO festival_profile_picks (profile_id, set_id, priority) VALUES ($1, $2, $3)', [`demo-profile-${p.key}`, setId, priority]);
    }
  }
}

async function seedCrew(client: PoolClient, meetAt: Date) {
  const ava = `${USER_PREFIX}ava`;
  await client.query(
    `INSERT INTO crews (id, festival_id, name, created_by, invite_code, max_members, created_at, updated_at) VALUES ($1, $2, 'Back Row Crew', $3, 'DEMOORCH', 30, now(), now())`,
    [CREW, MAIN, ava],
  );
  await client.query(
    `
  INSERT INTO
    crew_meeting_points (
      id,
      crew_id,
      created_by,
      label,
      location,
      type,
      meet_at,
      latitude,
      longitude,
      active,
      created_at,
      updated_at
    )
  VALUES
    (
      $1,
      $2,
      $3,
      $4,
      $5,
      'during',
      $6,
      $7,
      $8,
      TRUE,
      now(),
      now()
    )
`,
    [MEETING_POINT.id, CREW, ava, MEETING_POINT.label, MEETING_POINT.location, meetAt, MEETING_POINT.latitude, MEETING_POINT.longitude],
  );
  for (const [i, p] of PEOPLE.entries()) {
    const user = `${USER_PREFIX}${p.key}`;
    await client.query('INSERT INTO crew_members (crew_id, user_id, role) VALUES ($1, $2, $3)', [CREW, user, i === 0 ? 'owner' : 'member']);
    // The last-known position the Crew tab shows. The map draws live dots only (CREW_FIXES).
    await client.query(
      `
  INSERT INTO
    crew_member_status (
      crew_id,
      user_id,
      status,
      target_meeting_point_id,
      latitude,
      longitude,
      location_captured_at,
      updated_at
    )
  VALUES
    ($1, $2, $3, $4, $5, $6, now(), now())
`,
      [CREW, user, i === 0 ? 'at-stage' : 'here', i === 0 ? null : MEETING_POINT.id, CREW_FIXES[p.key]!.latitude, CREW_FIXES[p.key]!.longitude],
    );
  }
  await client.query(
    `INSERT INTO crew_polls (id, crew_id, created_by, question, options, multi_answer) VALUES ('demo-poll-meet', $1, $2, 'Where do we meet after the headliner?', $3::jsonb, FALSE)`,
    [CREW, ava, JSON.stringify(['Cinder Deck', 'Prism Dome'])],
  );
  for (const [key, option] of [['ava', 0], ['ben', 1], ['cleo', 0]] as const) {
    await client.query('INSERT INTO crew_poll_votes (poll_id, user_id, option_index) VALUES ($1, $2, $3)', ['demo-poll-meet', `${USER_PREFIX}${key}`, option]);
  }
  // Three people split it, so each share is a whole amount.
  await client.query(
    `INSERT INTO crew_expenses (id, crew_id, paid_by, created_by, description, amount, split_with) VALUES ('demo-expense-ice', $1, $2, $2, 'Ice for the cooler', 24.00, $3::jsonb)`,
    [CREW, ava, JSON.stringify(PEOPLE.slice(0, 3).map((p) => `${USER_PREFIX}${p.key}`))],
  );
}

/**
 * Gives one user the ended festival: a profile with picks, caught marks, ratings and a seat in its
 * crew. seedDemo calls it for every demo person. A capture script calls it after seedDemo for its
 * signed-in account, so that account's Wrap has numbers.
 */
export async function joinPastFestival(db: Pick<PoolClient, 'query'>, userId: string, name: string, history = PAST_HISTORY, role = 'member'): Promise<void> {
  const profile = `demo-profile-past-${userId}`;
  const setId = (artist: string) => `${PAST}-${slug(artist)}`;
  await db.query(
    `INSERT INTO festival_profiles (id, festival_id, user_id, name, picks_json, created_at, updated_at) VALUES ($1, $2, $3, $4, $5::jsonb, now(), now())`,
    [profile, PAST, userId, name, JSON.stringify(Object.fromEntries(history.map((p) => [setId(p.artist), p.priority])))],
  );
  for (const p of history) {
    await db.query('INSERT INTO festival_profile_picks (profile_id, set_id, priority) VALUES ($1, $2, $3)', [profile, setId(p.artist), p.priority]);
    await db.query('INSERT INTO set_caught (user_id, set_id, caught) VALUES ($1, $2, $3)', [userId, setId(p.artist), p.caught]);
    if (p.rating) await db.query('INSERT INTO set_ratings (user_id, set_id, rating, note) VALUES ($1, $2, $3, $4)', [userId, setId(p.artist), p.rating, p.note ?? '']);
  }
  await db.query('INSERT INTO crew_members (crew_id, user_id, role) VALUES ($1, $2, $3)', [PAST_CREW, userId, role]);
}

async function seedPast(client: PoolClient, date: string) {
  await insertFestival(client, PAST, 'Parkade Weekender', PAST_STAGES, [
    { label: 'Day 1', date: addDays(date, -8) },
    { label: 'Day 2', date: addDays(date, -7) },
  ]);
  for (const [i, [day, stage, artist, start, end]] of PAST_SETS.entries()) await insertSet(client, PAST, day, i, stage, artist, start, end);
  const user = (key: string) => `${USER_PREFIX}${key}`;
  await client.query(
    `INSERT INTO crews (id, festival_id, name, created_by, invite_code, max_members, created_at, updated_at) VALUES ($1, $2, 'Parkade Crew', $3, 'DEMOPARK', 30, now(), now())`,
    [PAST_CREW, PAST, user('ava')],
  );
  for (const [i, p] of PEOPLE.entries()) await joinPastFestival(client, user(p.key), p.name, pastHistory(i), i === 0 ? 'owner' : 'member');
  // Crew history for the crew Wrap: two meeting points, two polls and three split expenses.
  for (const [id, label, location] of [['demo-mp-past-1', 'Pillar B4', 'Level 1, by the lift'], ['demo-mp-past-2', 'The ticket booth', 'Exit side']]) {
    await client.query(
      `INSERT INTO crew_meeting_points (id, crew_id, created_by, label, location, type, active, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, 'during', FALSE, now(), now())`,
      [id, PAST_CREW, user('ava'), label, location],
    );
  }
  for (const [id, question, options] of [['demo-poll-past-1', 'Dinner before or after the first set?', ['Before', 'After']], ['demo-poll-past-2', 'Who drives on day 2?', ['Ben', 'Mika']]] as const) {
    await client.query(`INSERT INTO crew_polls (id, crew_id, created_by, question, options, multi_answer) VALUES ($1, $2, $3, $4, $5::jsonb, FALSE)`, [id, PAST_CREW, user('ben'), question, JSON.stringify(options)]);
  }
  const everyone = JSON.stringify(PEOPLE.map((p) => user(p.key)));
  for (const [id, key, description, amount] of [['demo-expense-past-1', 'ava', 'Parking pass', 40], ['demo-expense-past-2', 'ben', 'Group dinner', 95], ['demo-expense-past-3', 'cleo', 'Water run', 20]] as const) {
    await client.query(`INSERT INTO crew_expenses (id, crew_id, paid_by, created_by, description, amount, split_with) VALUES ($1, $2, $3, $3, $4, $5, $6::jsonb)`, [id, PAST_CREW, user(key), description, amount, everyone]);
  }
}

export async function seedDemo(pool: Pool, now = new Date()) {
  const { date, minute } = localNow(now);
  const today = todaySchedule(minute);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await deleteDemoRows(client);
    await insertFestival(
      client,
      MAIN,
      'Fernwick Fest',
      STAGES,
      [
        { label: 'Today', date },
        { label: 'Tomorrow', date: addDays(date, 1) },
      ],
      MAP_CONFIG,
    );
    const setIds: Record<string, string> = {};
    for (const [i, [stage, artist, start, end]] of today.entries()) setIds[artist] = await insertSet(client, MAIN, 0, i, stage, artist, start, end);
    for (const [i, [stage, artist, start, end]] of TOMORROW.entries()) setIds[artist] = await insertSet(client, MAIN, 1, i, stage, artist, start, end);
    await seedPeople(client, setIds);
    // The crew meets one hour after the demo "now", on a 5-minute mark.
    await seedCrew(client, new Date(Math.floor(now.getTime() / 300_000) * 300_000 + 3_600_000));
    await seedPast(client, date);

    await insertFestival(client, HUSH, 'Gridley Lane Weekend', [{ id: 'quay', name: 'Gate Six', color: '#1f9d6b' }, { id: 'pier', name: 'Mill Floor', color: '#8f4ad8' }], [
      { label: 'Saturday', date: addDays(date, 30) },
    ]);
    for (const [i, [stage, artist]] of HUSH_SETS.entries()) await insertSet(client, HUSH, 0, i, stage, artist, null, null);
    await client.query('COMMIT');
    return { festivals: [...FESTIVALS, PAST], date, sets: today.length + TOMORROW.length + HUSH_SETS.length + PAST_SETS.length, crewMembers: PEOPLE.length };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a !== '--remove');
  if (unknown.length > 0) throw new Error(`Unknown argument "${unknown[0]}". The only flag is --remove.`);
  const databaseUrl = process.env.SEED_DATABASE_URL;
  if (!databaseUrl) throw new Error('Set SEED_DATABASE_URL to the staging database.');
  assertStagingDatabase(databaseUrl);
  // SEED_NOW_SHIFT_MINUTES moves the demo clock ahead, so a capture taken minutes later still shows early-in-set progress.
  const shiftMinutes = Number(process.env.SEED_NOW_SHIFT_MINUTES ?? 0);
  if (!Number.isFinite(shiftMinutes)) throw new Error('SEED_NOW_SHIFT_MINUTES must be a number of minutes.');
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    if (args.includes('--remove')) {
      await removeDemo(pool);
      process.stdout.write(JSON.stringify({ removed: [...FESTIVALS, PAST] }) + '\n');
    } else {
      process.stdout.write(JSON.stringify(await seedDemo(pool, new Date(Date.now() + shiftMinutes * 60_000))) + '\n');
    }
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
