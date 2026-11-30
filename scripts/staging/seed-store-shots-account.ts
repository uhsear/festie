// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Gives the store-screenshot workflow a signed-in demo account on a throwaway runner database.
 * Run it after seed-demo-festival.ts, with the backend up:
 *
 *   SEED_DATABASE_URL=postgresql://.../name_staging SHOTS_API_ORIGIN=http://127.0.0.1:4000 \
 *   SHOTS_USERNAME=demo_riley SHOTS_PASSWORD=... node --import tsx/esm scripts/staging/seed-store-shots-account.ts
 *
 * It signs the account up through the public register endpoint (so the password is hashed by the
 * server), then adds the account to the demo crew with picks and gives the crew one meeting point.
 * It fails closed on the same _staging database-name rule as the demo seed.
 */

import { Pool } from 'pg';
import { assertStagingDatabase } from './seed-demo-festival';

const FESTIVAL = 'demo-moonlit-orchard';
const CREW = 'demo-crew-orchard';
const PROFILE = 'demo-profile-shots';
const PICKS: Record<string, string> = {
  'Marsh Choir Collective': 'must',
  'Nova Lemonade': 'must',
  'Glass Heron': 'want-to-see',
  'Mango Telescope': 'must',
  'Orbit Kitchen': 'want-to-see',
  'Static Orchard': 'maybe',
  'Brass Cathedral': 'want-to-see',
};

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}.`);
  return value;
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
  const databaseUrl = need('SEED_DATABASE_URL');
  assertStagingDatabase(databaseUrl);
  const origin = need('SHOTS_API_ORIGIN').replace(/\/+$/, '');
  const username = need('SHOTS_USERNAME');
  await register(origin, username, need('SHOTS_PASSWORD'));

  const pool = new Pool({ connectionString: databaseUrl });
  try {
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
    process.stdout.write(JSON.stringify({ userId, picks: Object.keys(picks).length }) + '\n');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
