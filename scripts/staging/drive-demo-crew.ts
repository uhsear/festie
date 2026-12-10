// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Keeps the demo crew's live map dots up while a store capture runs. A live dot is not a database
 * row: the server holds each member's last fix for two minutes. This script signs in as every demo
 * crew member and posts that member's position every 20 seconds until it is stopped.
 *
 *   SHOTS_API_ORIGIN=http://127.0.0.1:4000 SHOTS_PASSWORD=... \
 *     node --import tsx/esm scripts/staging/drive-demo-crew.ts
 *
 * seed-store-shots-android.ts gives the demo members that password, on the runner database only.
 * Never point it at production: it refuses any origin that is not a loopback address.
 */

import { CREW_FIXES, MEETING_POINT, PEOPLE } from './seed-demo-festival';

const CREW = 'demo-crew-orchard';
const EVERY_MS = 20_000;
// Metres east and north of the meeting point. Brag capture: spread all five across the site, at
// least 60 m from every stage pin, label, amenity and the meeting point (run 2 map frame).
const AROUND_PIN: Record<string, [number, number]> = { ava: [-90, 90], ben: [60, 110], cleo: [-195, -110], mika: [-60, -115], tomas: [45, -110] };

function position(key: string): { lat: number; lng: number } {
  const ring = AROUND_PIN[key];
  if (!ring) return { lat: CREW_FIXES[key]!.latitude, lng: CREW_FIXES[key]!.longitude };
  const metresPerDegree = 111_320;
  return {
    lat: MEETING_POINT.latitude + ring[1] / metresPerDegree,
    lng: MEETING_POINT.longitude + ring[0] / (metresPerDegree * Math.cos((MEETING_POINT.latitude * Math.PI) / 180)),
  };
}

function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}.`);
  return value;
}

async function post(url: string, body: object, token?: string): Promise<{ data: { token: string } }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-festie-client': 'native', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`POST ${url} failed with ${res.status}: ${await res.text()}`);
  return (await res.json()) as { data: { token: string } };
}

async function main() {
  const origin = need('SHOTS_API_ORIGIN').replace(/\/+$/, '');
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) {
    throw new Error(`Refusing to post demo positions to "${origin}". Set SHOTS_API_ORIGIN to the backend on this machine, such as http://127.0.0.1:4000.`);
  }
  const password = need('SHOTS_PASSWORD');
  const members: { name: string; token: string; lat: number; lng: number }[] = [];
  for (const p of PEOPLE) {
    const { data } = await post(`${origin}/api/v1/auth/login`, { username: p.name, password });
    members.push({ name: p.name, token: data.token, ...position(p.key) });
  }
  for (;;) {
    const now = Date.now();
    for (const m of members) {
      const body = { lat: m.lat, lng: m.lng, accuracy: 8, capturedAt: new Date(now).toISOString(), expiresAt: new Date(now + 3_600_000).toISOString() };
      await post(`${origin}/api/v1/crews/${CREW}/live-location`, body, m.token).catch((err) => console.error(`${m.name}: ${(err as Error).message}`));
    }
    process.stdout.write(`${new Date(now).toISOString()} posted ${members.length} positions\n`);
    await new Promise((resolve) => setTimeout(resolve, EVERY_MS));
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
