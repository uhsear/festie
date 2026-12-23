import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  schemas,
  validate,
  normalizePickPayload,
  normalizeNotePayload,
  normalizeReminderPayload,
  artistDisplayName,
  normalizeSetArtists,
  lineupImportRequestSchema,
} from '../lib/schemas.js';
import {
  userResponseSchema,
  festivalDepth1ResponseSchema,
  crewResponseSchema,
  meetingPointResponseSchema,
  festivalListItemResponseSchema,
  profileResponseSchema,
  crewPollResponseSchema,
  crewExpenseResponseSchema,
  crewSettlementPlanResponseSchema,
  crewPackingItemResponseSchema,
  crewRideOfferResponseSchema,
  crewMemberStatusResponseSchema,
  crewActivityEntryResponseSchema,
  notificationPrefsResponseSchema,
  authEnvelopeResponseSchema,
} from '../lib/responseSchemas.js';
import { serializeOwnProfile, serializeProfileForViewer } from '../lib/helpers/export-utils.js';
import { serializePublicUser } from '../lib/helpers.js';

// ── Authentication schemas ──────────────────────────────────────────────

describe('schemas: register', () => {
  const DOB = '1995-01-01'; // an adult DOB that clears the 18+ gate

  it('accepts valid registration', () => {
    const result = schemas.register.safeParse({
      username: 'testuser',
      password: 'Str0ngTest!Pw',
      confirmPassword: 'Str0ngTest!Pw',
      dateOfBirth: DOB,
      tosAccepted: true, email: `${'testuser'}@example.com`,
    });
    assert.ok(result.success);
  });

  it('rejects empty username', () => {
    const result = schemas.register.safeParse({
      username: '',
      password: 'Str0ngTest!Pw',
      confirmPassword: 'Str0ngTest!Pw',
      dateOfBirth: DOB,
      tosAccepted: true, email: `${''}@example.com`,
    });
    assert.ok(!result.success);
  });

  it('rejects password shorter than 8 chars', () => {
    const result = schemas.register.safeParse({
      username: 'user',
      password: 'short',
      confirmPassword: 'short',
      dateOfBirth: DOB,
      tosAccepted: true, email: `${'user'}@example.com`,
    });
    assert.ok(!result.success);
  });

  it('accepts a registration with no confirmPassword', () => {
    const result = schemas.register.safeParse({
      username: 'noconfirm',
      password: 'Str0ngTest!Pw',
      dateOfBirth: DOB,
      tosAccepted: true, email: 'noconfirm@example.com',
    });
    assert.ok(result.success);
  });

  it('rejects mismatched passwords', () => {
    const result = schemas.register.safeParse({
      username: 'user',
      password: 'Str0ngTest!Pw',
      confirmPassword: 'different123',
      dateOfBirth: DOB,
      tosAccepted: true, email: `${'user'}@example.com`,
    });
    assert.ok(!result.success);
  });

  it('rejects tosAccepted=false', () => {
    const result = schemas.register.safeParse({
      username: 'user',
      password: 'Str0ngTest!Pw',
      confirmPassword: 'Str0ngTest!Pw',
      dateOfBirth: DOB,
      tosAccepted: false,
    });
    assert.ok(!result.success);
  });

  it('rejects a registrant under 18', () => {
    const tenYearsAgo = `${new Date().getUTCFullYear() - 10}-01-01`;
    const result = schemas.register.safeParse({
      username: 'kiddo',
      password: 'Str0ngTest!Pw',
      confirmPassword: 'Str0ngTest!Pw',
      dateOfBirth: tenYearsAgo,
      tosAccepted: true, email: `${'kiddo'}@example.com`,
    });
    assert.ok(!result.success);
  });

  it('rejects a missing/malformed date of birth', () => {
    const result = schemas.register.safeParse({
      username: 'user',
      password: 'Str0ngTest!Pw',
      confirmPassword: 'Str0ngTest!Pw',
      dateOfBirth: 'not-a-date',
      tosAccepted: true, email: `${'user'}@example.com`,
    });
    assert.ok(!result.success);
  });

  it('allows optional email', () => {
    const result = schemas.register.safeParse({
      username: 'user',
      password: 'Str0ngTest!Pw',
      confirmPassword: 'Str0ngTest!Pw',
      dateOfBirth: DOB,
      tosAccepted: true,
      email: 'test@example.com',
    });
    assert.ok(result.success);
  });

  it('rejects an empty email string (FND-023)', () => {
    const result = schemas.register.safeParse({
      username: 'user',
      password: 'Str0ngTest!Pw',
      confirmPassword: 'Str0ngTest!Pw',
      dateOfBirth: DOB,
      tosAccepted: true,
      email: '',
    });
    assert.ok(!result.success);
  });
});

describe('schemas: login', () => {
  it('accepts valid login', () => {
    const result = schemas.login.safeParse({
      username: 'testuser',
      password: 'Str0ngTest!Pw',
    });
    assert.ok(result.success);
  });

  it('rejects empty username', () => {
    const result = schemas.login.safeParse({ username: '', password: 'pass' });
    assert.ok(!result.success);
  });

  it('rejects empty password', () => {
    const result = schemas.login.safeParse({ username: 'user', password: '' });
    assert.ok(!result.success);
  });

  it('rejects missing fields', () => {
    const result = schemas.login.safeParse({});
    assert.ok(!result.success);
  });
});

describe('schemas: changePassword', () => {
  it('accepts valid password change', () => {
    const result = schemas.changePassword.safeParse({
      currentPassword: 'oldpass123',
      newPassword: 'newpass456',
      confirmPassword: 'newpass456',
    });
    assert.ok(result.success);
  });

  it('rejects mismatched confirm', () => {
    const result = schemas.changePassword.safeParse({
      currentPassword: 'oldpass123',
      newPassword: 'newpass456',
      confirmPassword: 'different789',
    });
    assert.ok(!result.success);
  });

  it('rejects short new password', () => {
    const result = schemas.changePassword.safeParse({
      currentPassword: 'oldpass123',
      newPassword: 'short',
      confirmPassword: 'short',
    });
    assert.ok(!result.success);
  });
});

// ── Notification schemas ────────────────────────────────────────────────

describe('schemas: notificationPrefs', () => {
  it('accepts valid preferences', () => {
    const result = schemas.notificationPrefs.safeParse({
      crewUpdates: true,
      setReminders: false,
      scheduleChanges: true,
    });
    assert.ok(result.success);
  });

  it('accepts DND times', () => {
    const result = schemas.notificationPrefs.safeParse({
      dndStart: '22:00',
      dndEnd: '08:00',
    });
    assert.ok(result.success);
  });

  it('rejects invalid DND time format', () => {
    const result = schemas.notificationPrefs.safeParse({
      dndStart: '25:00',
    });
    assert.ok(!result.success);
  });

  it('accepts crew type toggles and the allowed must-see lead times only', () => {
    assert.ok(schemas.notificationPrefs.safeParse({ crewPolls: false, mustSeeReminderMinutes: 15 }).success);
    assert.ok(schemas.notificationPrefs.safeParse({ mustSeeReminderMinutes: null }).success);
    assert.ok(!schemas.notificationPrefs.safeParse({ mustSeeReminderMinutes: 20 }).success);
  });

  it('rejects extra properties (strict mode)', () => {
    const result = schemas.notificationPrefs.safeParse({
      crewUpdates: true,
      unknownField: 'bad',
    });
    assert.ok(!result.success);
  });
});

describe('schemas: pushToken', () => {
  it('accepts valid token', () => {
    const result = schemas.pushToken.safeParse({
      token: 'a'.repeat(50),
      platform: 'web',
    });
    assert.ok(result.success);
  });

  it('rejects token shorter than 20 chars', () => {
    const result = schemas.pushToken.safeParse({
      token: 'short',
      platform: 'web',
    });
    assert.ok(!result.success);
  });

  it('defaults platform to web', () => {
    const result = schemas.pushToken.safeParse({ token: 'a'.repeat(50) });
    assert.ok(result.success);
    assert.equal(result.data.platform, 'web');
  });

  it('rejects invalid platform', () => {
    const result = schemas.pushToken.safeParse({
      token: 'a'.repeat(50),
      platform: 'windows',
    });
    assert.ok(!result.success);
  });
});

// ── Crew schemas ────────────────────────────────────────────────────────

describe('schemas: crewStatus', () => {
  it('accepts each status value and null, rejects unknown', () => {
    for (const status of ['on-my-way', 'here', 'delayed', 'at-camp', 'at-stage', 'break', 'lost', null]) {
      assert.equal(schemas.crewStatus.safeParse({ status }).success, true, String(status));
    }
    assert.equal(schemas.crewStatus.safeParse({ status: 'asleep' }).success, false);
  });
});

describe('schemas: live location heading and speed', () => {
  const fix = { lat: 41.8781, lng: -87.6298, capturedAt: '2026-06-06T18:00:00.000Z' };
  const expiresAt = '2026-06-06T19:00:00.000Z';
  const parsers = {
    locationShare: (extra: object) => schemas.locationShare.parse({ crewId: 'c1', position: { ...fix, ...extra } }).position!,
    locationUpdate: (extra: object) => schemas.locationUpdate.parse({ crewId: 'c1', ...fix, ...extra }),
    liveLocationFix: (extra: object) => schemas.liveLocationFix.parse({ ...fix, expiresAt, ...extra }),
  };
  const fieldsOf = { locationShare: ['heading'], locationUpdate: ['heading', 'speed'], liveLocationFix: ['heading', 'speed'] };

  // iOS sends -1 for unknown, and NaN arrives as null over JSON.
  for (const [name, parse] of Object.entries(parsers)) {
    it(`${name} drops an invalid value and keeps the fix`, () => {
      for (const field of fieldsOf[name as keyof typeof fieldsOf]) {
        for (const bad of [-1, null]) {
          const out = parse({ [field]: bad }) as Record<string, unknown>;
          assert.equal(out[field], undefined, `${field}=${bad}`);
          assert.equal(out.lat, fix.lat);
        }
        assert.equal((parse({ [field]: 90 }) as Record<string, unknown>)[field], 90);
      }
      assert.throws(() => parse({ lat: 200 }));
    });
  }
});

describe('schemas: crewCreate', () => {
  it('accepts valid crew', () => {
    const result = schemas.crewCreate.safeParse({
      name: 'My Crew',
      festivalId: 'fest-123',
    });
    assert.ok(result.success);
  });

  it('rejects empty crew name', () => {
    const result = schemas.crewCreate.safeParse({
      name: '',
      festivalId: 'fest-123',
    });
    assert.ok(!result.success);
  });

  it('rejects crew name over 60 chars', () => {
    const result = schemas.crewCreate.safeParse({
      name: 'a'.repeat(61),
      festivalId: 'fest-123',
    });
    assert.ok(!result.success);
  });
});

describe('schemas: crewJoin', () => {
  it('accepts valid invite code', () => {
    const result = schemas.crewJoin.safeParse({ inviteCode: 'ABC123' });
    assert.ok(result.success);
  });

  it('rejects code shorter than 4 chars', () => {
    const result = schemas.crewJoin.safeParse({ inviteCode: 'AB' });
    assert.ok(!result.success);
  });

  it('rejects code longer than 12 chars', () => {
    const result = schemas.crewJoin.safeParse({ inviteCode: 'a'.repeat(13) });
    assert.ok(!result.success);
  });
});

// ── Festival schemas ────────────────────────────────────────────────────

describe('schemas: artists per set', () => {
  const festival = (n: number) => ({
    name: 'F',
    stages: [{ id: 'st', name: 'Main' }],
    days: [{ date: '2027-01-01', label: 'Fri', sets: [{ id: 's1', stageId: 'st', startTime: '20:00', artists: Array.from({ length: n }, (_, i) => ({ name: `A${i}` })) }] }],
  });
  it('accepts an 8-artist set and rejects a 9-artist set', () => {
    assert.equal(schemas.festivalCreate.safeParse(festival(8)).success, true);
    assert.equal(schemas.festivalCreate.safeParse(festival(9)).success, false);
  });
  it('accepts the joined artist string of 8 long names next to artists[]', () => {
    const names = Array.from({ length: 8 }, (_, i) => `${i}`.padEnd(40, 'x'));
    const f = festival(8);
    const set: Record<string, unknown> = f.days[0]!.sets[0]!;
    set.artists = names.map((name) => ({ name }));
    set.artist = names.join(' b2b ');
    assert.equal(schemas.festivalCreate.safeParse(f).success, true);
  });
  it('accepts an import row that joins 8 long names', () => {
    const artist = Array.from({ length: 8 }, (_, i) => `${i}`.padEnd(40, 'x')).join(' b2b ');
    const r = lineupImportRequestSchema.safeParse({ rows: [{ row: 1, artist }] });
    assert.equal(r.success, true);
  });
});

describe('schemas: festivalCreate', () => {
  it('accepts valid festival', () => {
    const result = schemas.festivalCreate.safeParse({
      name: 'Summer Fest',
      stages: [{ name: 'Main Stage' }],
      days: [{ date: '2026-06-01' }],
    });
    assert.ok(result.success);
  });

  it('rejects empty name', () => {
    const result = schemas.festivalCreate.safeParse({ name: '' });
    assert.ok(!result.success);
  });

  it('rejects more than 20 stages', () => {
    const stages = Array.from({ length: 21 }, (_, i) => ({ name: `Stage ${i}` }));
    const result = schemas.festivalCreate.safeParse({ name: 'Fest', stages });
    assert.ok(!result.success);
  });

  it('rejects more than 10 days', () => {
    const days = Array.from({ length: 11 }, () => ({ date: '2026-06-01' }));
    const result = schemas.festivalCreate.safeParse({ name: 'Fest', days });
    assert.ok(!result.success);
  });
});

// ── Payload normalizers ─────────────────────────────────────────────────

describe('schemas: normalizePickPayload', () => {
  it('normalizes valid picks', () => {
    const result = normalizePickPayload({ 'set-1': 'must', 'set-2': 'maybe' }, { MAX_PICKS: 500 });
    assert.ok(result.value);
    assert.equal(result.value['set-1'], 'must');
    assert.equal(result.value['set-2'], 'maybe');
  });

  it('rejects invalid priority', () => {
    const result = normalizePickPayload({ 'set-1': 'invalid' }, { MAX_PICKS: 500 });
    assert.ok(result.error);
    assert.ok(result.error.includes('Invalid priority'));
  });

  it('rejects non-object input', () => {
    assert.ok(normalizePickPayload(null, { MAX_PICKS: 10 }).error);
    assert.ok(normalizePickPayload([], { MAX_PICKS: 10 }).error);
    assert.ok(normalizePickPayload('string', { MAX_PICKS: 10 }).error);
  });

  it('rejects when too many picks', () => {
    const picks: Record<string, string> = {};
    for (let i = 0; i < 10; i++) picks[`set-${i}`] = 'must';
    const result = normalizePickPayload(picks, { MAX_PICKS: 5 });
    assert.ok(result.error);
    assert.ok(result.error.includes('Too many'));
  });

  it('strips dangerous record keys (__proto__)', () => {
    const result = normalizePickPayload({ '__proto__': 'must' }, { MAX_PICKS: 500 });
    assert.ok(!result.error);
    assert.equal(Object.keys(result.value).length, 0);
  });
});

describe('schemas: normalizeNotePayload', () => {
  it('normalizes valid notes', () => {
    const result = normalizeNotePayload(
      { 'set-1': 'Great show!' },
      { MAX_NOTES: 500, MAX_NOTE_LENGTH: 1000 },
    );
    assert.ok(result.value);
    assert.equal(result.value['set-1'], 'Great show!');
  });

  it('rejects non-string note', () => {
    const result = normalizeNotePayload({ 'set-1': 123 }, { MAX_NOTES: 500, MAX_NOTE_LENGTH: 1000 });
    assert.ok(result.error);
  });

  it('rejects too many notes', () => {
    const notes: Record<string, string> = {};
    for (let i = 0; i < 10; i++) notes[`set-${i}`] = 'note';
    const result = normalizeNotePayload(notes, { MAX_NOTES: 5, MAX_NOTE_LENGTH: 1000 });
    assert.ok(result.error);
  });

  it('rejects note that is too long', () => {
    const result = normalizeNotePayload(
      { 'set-1': 'x'.repeat(3000) },
      { MAX_NOTES: 500, MAX_NOTE_LENGTH: 1000 },
    );
    assert.ok(result.error);
  });
});

describe('schemas: normalizeReminderPayload', () => {
  it('normalizes valid reminders', () => {
    const result = normalizeReminderPayload(
      { 'set-1': 15, 'set-2': 30 },
      { MAX_REMINDERS: 100 },
    );
    assert.ok(result.value);
    assert.equal(result.value['set-1'], 15);
    assert.equal(result.value['set-2'], 30);
  });

  it('rejects invalid reminder minutes', () => {
    const result = normalizeReminderPayload({ 'set-1': 7 }, { MAX_REMINDERS: 100 });
    assert.ok(result.error);
  });

  it('rejects non-object input', () => {
    assert.ok(normalizeReminderPayload(null, { MAX_REMINDERS: 10 }).error);
  });
});

describe('schemas: artistDisplayName', () => {
  it('joins multiple artists with separator', () => {
    const artists = [{ name: 'DJ A' }, { name: 'DJ B' }];
    assert.equal(artistDisplayName(artists, 'b2b'), 'DJ A b2b DJ B');
  });

  it('returns single artist name', () => {
    assert.equal(artistDisplayName([{ name: 'Solo' }]), 'Solo');
  });

  it('returns Unknown for empty array', () => {
    assert.equal(artistDisplayName([]), 'Unknown');
  });

  it('returns Unknown for null', () => {
    assert.equal(artistDisplayName(null as any), 'Unknown');
  });

  it('uses custom separator', () => {
    const artists = [{ name: 'A' }, { name: 'B' }];
    assert.equal(artistDisplayName(artists, 'vs'), 'A vs B');
  });
});

describe('schemas: normalizeSetArtists', () => {
  it('normalizes artists array', () => {
    const result = normalizeSetArtists({
      artists: [{ name: 'DJ Alpha', links: { spotify: 'https://open.spotify.com/artist/123' } }],
    });
    assert.equal(result.length, 1);
    assert.equal(result[0].name, 'DJ Alpha');
  });

  it('falls back to old artist field', () => {
    const result = normalizeSetArtists({ artist: 'DJ Legacy' });
    assert.equal(result.length, 1);
    assert.equal(result[0].name, 'DJ Legacy');
  });

  it('returns empty array for missing artist', () => {
    const result = normalizeSetArtists({});
    assert.equal(result.length, 0);
  });

  it('limits to MAX_ARTISTS_PER_SET', () => {
    const artists = Array.from({ length: 10 }, (_, i) => ({ name: `Artist ${i}` }));
    const result = normalizeSetArtists({ artists });
    assert.equal(result.length, 8);
  });

  it('includes linkUrl as spotify link in backward compat', () => {
    const result = normalizeSetArtists({
      artist: 'DJ Test',
      linkUrl: 'https://open.spotify.com/abc',
    });
    assert.equal(result[0].links.spotify, 'https://open.spotify.com/abc');
  });

  it('ignores non-http linkUrl in backward compat', () => {
    const result = normalizeSetArtists({
      artist: 'DJ Test',
      linkUrl: 'not-a-url',
    });
    assert.deepEqual(result[0].links, {});
  });
});

// ── validate middleware factory ──────────────────────────────────────────

describe('schemas: validate middleware', () => {
  it('sets req.validatedBody on success and calls next', () => {
    const middleware = validate(schemas.login);
    const req: any = { body: { username: 'test', password: 'pass123' } };
    let nextCalled = false;
    const res: any = {};
    middleware(req, res, () => { nextCalled = true; });
    assert.ok(nextCalled);
    assert.equal(req.validatedBody.username, 'test');
  });

  it('calls sendError on validation failure', () => {
    const middleware = validate(schemas.login);
    const req: any = { body: {} };
    let statusSet: any = null;
    let jsonSent: any = null;
    const res: any = {
      setHeader() {},
      status(s: number) { statusSet = s; return res; },
      json(body: any) { jsonSent = body; return res; },
    };
    middleware(req, res, () => { throw new Error('next should not be called'); });
    assert.equal(statusSet, 400);
    assert.ok(jsonSent.error);
  });
});

// ── Response (OUTPUT) schemas ────────────────────────────────────────────
// Guard that a REAL serialized payload parses against its response schema. Each
// payload is JSON-round-tripped first to mimic the wire (timestamptz → ISO
// string), exactly as a client would decode it.

describe('responseSchemas: serialized payloads parse', () => {
  const wire = (v: unknown) => JSON.parse(JSON.stringify(v));

  it('userResponseSchema parses serializePublicUser output (full + minimal)', () => {
    // Full user (every optional populated) — uses the REAL serializer.
    const full = serializePublicUser({
      id: 'user-1',
      username: 'alice',
      displayName: 'Alice',
      avatarKey: 'k123',
      avatarVersion: 'v9',
      email: 'a@b.com',
      emailVerifiedAt: new Date().toISOString(),
      venmoHandle: '@alice',
      cashappCashtag: null,
      paypalHandle: null,
    });
    const parsedFull = userResponseSchema.parse(wire(full));
    assert.equal(parsedFull.id, 'user-1');
    assert.equal(parsedFull.emailVerified, true);
    assert.ok(parsedFull.avatarUrl && parsedFull.avatarUrl.includes('avatars'));

    // Minimal user → nulls for name/avatarUrl/email/handles, emailVerified false.
    const minimal = serializePublicUser({ id: 'u2', username: 'bob' });
    const parsedMin = userResponseSchema.parse(wire(minimal));
    assert.equal(parsedMin.name, null);
    assert.equal(parsedMin.avatarUrl, null);
    assert.equal(parsedMin.emailVerified, false);
    assert.equal(parsedMin.publicSchedule, false);
  });

  it('publicSchedule schema accepts only a boolean', () => {
    assert.ok(schemas.publicSchedule.safeParse({ publicSchedule: true }).success);
    assert.ok(schemas.publicSchedule.safeParse({ publicSchedule: false }).success);
    assert.equal(schemas.publicSchedule.safeParse({ publicSchedule: 'yes' }).success, false);
    assert.equal(schemas.publicSchedule.safeParse({}).success, false);
  });

  it('festivalDepth1ResponseSchema parses a depth=1 festival payload', () => {
    // Mirrors routes/festival-reads.ts depth===1 mapper exactly.
    const now = new Date().toISOString();
    const payload = {
      id: 'fest-1',
      name: 'Test Fest',
      location: 'Open Field',
      stages: [{ id: 'stage-1', name: 'Main', color: '#666666', latitude: 51.5, longitude: -0.12 }],
      days: [
        {
          label: 'Day 1',
          date: '2026-07-01',
          sets: [
            {
              id: 'set-1',
              artist: 'DJ A',
              artists: [{ name: 'DJ A', links: { spotify: 'https://open.spotify.com/x' } }],
              stageId: 'stage-1',
              startTime: '12:00',
              endTime: '13:00',
            },
          ],
        },
      ],
      lineup: [
        {
          id: 'lu-1',
          artists: [{ name: 'DJ A', links: {} }],
          displayName: null,
          tier: null,
          dayDate: null,
          status: 'announced',
          announcedAt: '2026-11-20',
          linkedSetIds: [],
        },
      ],
      mapConfig: null,
      createdAt: now,
      updatedAt: now,
    };
    const parsed = festivalDepth1ResponseSchema.parse(wire(payload));
    assert.equal(parsed.stages[0]!.latitude, 51.5);
    assert.equal(parsed.days[0]!.sets[0]!.id, 'set-1');

    // mapConfig present (reuses the strict request validator's shape) also parses.
    const mapped = festivalDepth1ResponseSchema.parse(
      wire({ ...payload, mapConfig: { version: 1, center: [-0.12, 51.5] } }),
    );
    assert.equal(mapped.mapConfig?.version, 1);
  });

  it('crewResponseSchema parses serializeCrewWithMembers output (owner view)', () => {
    // Mirrors routes/crews.ts serializeCrewWithMembers for an owner requester.
    const now = new Date().toISOString();
    const payload = {
      id: 'crew-1',
      festivalId: 'fest-1',
      name: 'The Crew',
      owner: 'user-1',
      createdBy: 'user-1',
      maxMembers: 30,
      reformedFrom: null,
      createdAt: now,
      updatedAt: now,
      homeBaseLocation: null,
      homeBaseTime: null,
      homeBaseUpdatedAt: null,
      photoAlbumUrl: null,
      totem_name: null,
      totem_emoji: null,
      inviteLocked: false,
      homeBasePlanB: null,
      role: 'owner',
      joinedAt: now,
      inviteCode: 'ABCD12',
      inviteExpiresAt: null,
      members: [
        {
          userId: 'user-1',
          username: 'alice',
          name: 'alice',
          avatarKey: null,
          avatarVersion: null,
          role: 'owner',
          joinedAt: now,
        },
      ],
      memberCount: 1,
    };
    const parsed = crewResponseSchema.parse(wire(payload));
    assert.equal(parsed.owner, 'user-1');
    assert.equal(parsed.inviteCode, 'ABCD12');
    assert.equal(parsed.members[0]!.role, 'owner');
    assert.equal(parsed.memberCount, 1);
  });

  it('meetingPointResponseSchema parses a store row (Date timestamps → ISO)', () => {
    // Mirrors lib/db/stores/crews.ts meetingPoints.listByCrew row (pg returns
    // timestamptz as Date; JSON.stringify renders them as ISO on the wire).
    const row = {
      id: 'mp-1',
      crew_id: 'crew-1',
      created_by: 'user-1',
      label: 'The big tree',
      location: 'North field',
      type: 'during',
      meet_at: new Date(),
      stage_reference: null,
      expires_at: null,
      latitude: 51.5,
      longitude: -0.12,
      recurs_daily: false,
      active: true,
      created_at: new Date(),
      updated_at: new Date(),
      creator_name: 'alice',
    };
    const parsed = meetingPointResponseSchema.parse(wire(row));
    assert.equal(parsed.id, 'mp-1');
    assert.equal(parsed.recurs_daily, false);
    assert.equal(typeof parsed.meet_at, 'string');
    assert.equal(parsed.creator_name, 'alice');
  });

  it('festivalListItemResponseSchema parses a GET /festivals summary row', () => {
    // Mirrors routes/festival-reads.ts router.get('/') mapper.
    const row = {
      id: 'fest-1',
      name: 'Test Fest',
      location: '',
      stageCount: 3,
      dayCount: 2,
      lineupCount: 5,
      startDate: '2026-07-01',
      endDate: '2026-07-02',
    };
    const parsed = festivalListItemResponseSchema.parse(wire(row));
    assert.equal(parsed.stageCount, 3);
    assert.equal(parsed.lineupCount, 5);
    // Dateless festival → null range still parses.
    const noDates = festivalListItemResponseSchema.parse(
      wire({ ...row, startDate: null, endDate: null }),
    );
    assert.equal(noDates.startDate, null);
  });

  it('profileResponseSchema parses own + viewer + orphan profiles', () => {
    const now = new Date().toISOString();
    // OWN profile (real serializer) — notes/reminders present.
    const own = serializeOwnProfile(
      {
        id: 'prof-1', festivalId: 'fest-1', userId: 'user-1', name: 'alice',
        picks: { 'set-1': 'must', 'set-2': 'maybe' }, notes: { 'set-1': 'front rail' },
        reminders: { 'set-1': 15 }, createdAt: now, updatedAt: now,
      },
      { id: 'user-1', username: 'alice', avatarKey: 'k', avatarVersion: 'v' },
    );
    const parsedOwn = profileResponseSchema.parse(wire(own));
    assert.equal(parsedOwn.picks['set-1'], 'must');
    assert.equal(parsedOwn.notes!['set-1'], 'front rail');
    assert.equal(parsedOwn.reminders!['set-1'], 15);

    // VIEWER of someone else's profile — notes/reminders omitted.
    const viewer = serializeProfileForViewer(
      { id: 'prof-2', festivalId: 'fest-1', userId: 'user-2', name: 'bob', picks: {}, notes: { x: 'secret' }, createdAt: now, updatedAt: now },
      'user-1',
      null,
    );
    const parsedViewer = profileResponseSchema.parse(wire(viewer));
    assert.equal(parsedViewer.avatarUrl, null);
    assert.equal(parsedViewer.notes, undefined);

    // ORPHAN profile (unclaimed import) → userId null still parses.
    const orphan = serializeProfileForViewer(
      { id: 'prof-3', festivalId: 'fest-1', userId: null, name: 'imported', picks: {}, createdAt: now, updatedAt: now },
      'user-1',
      null,
    );
    assert.equal(profileResponseSchema.parse(wire(orphan)).userId, null);
  });

  it('crewPollResponseSchema parses list (votes/vote_count) + bare create rows', () => {
    const now = new Date().toISOString();
    // LIST row: vote_count is a STRING (bigint), votes carry option/user_id (LEFT JOIN ⇒ may be null).
    const listRow = {
      id: 'poll-1', crew_id: 'crew-1', created_by: 'user-1', question: 'Where to meet?',
      options: ['Gate A', 'Gate B'], closes_at: null, closed: false, created_at: now,
      vote_count: '2', votes: [{ option: 0, user_id: 'user-1' }, { option: null, user_id: null }],
    };
    const parsed = crewPollResponseSchema.parse(wire(listRow));
    assert.equal(parsed.vote_count, '2');
    assert.equal(parsed.votes![1]!.option, null);

    // CREATE/close row: no vote_count/votes — still parses (both optional).
    const bare = { id: 'poll-2', crew_id: 'crew-1', created_by: 'user-1', question: 'Q', options: ['a'], closes_at: now, closed: true, created_at: now };
    const parsedBare = crewPollResponseSchema.parse(wire(bare));
    assert.equal(parsedBare.vote_count, undefined);
  });

  it('crewExpenseResponseSchema parses a ledger row (amount is a NUMERIC string)', () => {
    const now = new Date();
    // node-postgres returns NUMERIC `amount` as a string; list adds paid_by_name.
    const listRow = {
      id: 'exp-1', crew_id: 'crew-1', paid_by: 'user-1', description: 'Beer run',
      amount: '42.50', split_with: ['user-1', 'user-2'], category: 'food', planned: false,
      created_at: now, paid_by_name: 'alice',
    };
    const parsed = crewExpenseResponseSchema.parse(wire(listRow));
    assert.equal(parsed.amount, '42.50');
    assert.equal(parsed.paid_by_name, 'alice');
    // create/getById row omits paid_by_name.
    const bare = { ...listRow, paid_by_name: undefined };
    assert.equal(crewExpenseResponseSchema.parse(wire(bare)).paid_by_name, undefined);
  });

  it('crewSettlementPlanResponseSchema parses balances + settlements w/ payee handles', () => {
    const payload = {
      balances: [{ userId: 'user-1', username: 'alice', balance: 21.25 }, { userId: 'user-2', username: 'bob', balance: -21.25 }],
      settlements: [
        {
          fromUserId: 'user-2', fromName: 'bob', toUserId: 'user-1', toName: 'alice',
          amountCents: 2125, amount: 21.25,
          payeeHandles: { venmo: '@alice', cashapp: null, paypal: null },
        },
      ],
    };
    const parsed = crewSettlementPlanResponseSchema.parse(wire(payload));
    assert.equal(parsed.settlements[0]!.amountCents, 2125);
    assert.equal(parsed.settlements[0]!.payeeHandles.cashapp, null);
  });

  it('crewPackingItemResponseSchema parses list (creator_name) + bare rows', () => {
    const now = new Date();
    const listRow = { id: 'pack-1', crew_id: 'crew-1', created_by: 'user-1', label: 'Tent', brought_by: 'alice', claimed: true, created_at: now, creator_name: 'alice' };
    const parsed = crewPackingItemResponseSchema.parse(wire(listRow));
    assert.equal(parsed.claimed, true);
    assert.equal(parsed.creator_name, 'alice');
    // create row: brought_by null, no creator_name.
    const bare = { id: 'pack-2', crew_id: 'crew-1', created_by: 'user-1', label: 'Ice', brought_by: null, claimed: false, created_at: now };
    assert.equal(crewPackingItemResponseSchema.parse(wire(bare)).brought_by, null);
  });

  it('crewRideOfferResponseSchema parses a fully-null offer + populated offer', () => {
    const now = new Date();
    const nullish = { id: 'ride-1', crew_id: 'crew-1', created_by: 'user-1', driver: null, seats: null, depart_from: null, depart_at: null, note: null, created_at: now };
    assert.equal(crewRideOfferResponseSchema.parse(wire(nullish)).seats, null);
    const full = { ...nullish, driver: 'alice', seats: 4, depart_from: 'Lot C', depart_at: '18:00', note: 'meet by van', creator_name: 'alice' };
    const parsed = crewRideOfferResponseSchema.parse(wire(full));
    assert.equal(parsed.seats, 4);
    assert.equal(parsed.creator_name, 'alice');
  });

  it('crewMemberStatusResponseSchema parses list (joined identity) + bare upsert row', () => {
    const now = new Date();
    // LIST row: joined username/name/avatar present; breadcrumb coords present.
    const listRow = {
      crew_id: 'crew-1', user_id: 'user-1', status: 'on-my-way', target_meeting_point_id: 'mp-1',
      eta_minutes: 10, note: null, latitude: 51.5, longitude: -0.12, location_captured_at: now,
      updated_at: now, username: 'alice', name: 'Alice', avatar_key: null, avatar_version: null,
    };
    const parsed = crewMemberStatusResponseSchema.parse(wire(listRow));
    assert.equal(parsed.eta_minutes, 10);
    assert.equal(parsed.username, 'alice');
    // upsert row: no joined fields, status-only (coords null).
    const bare = { crew_id: 'crew-1', user_id: 'user-1', status: null, target_meeting_point_id: null, eta_minutes: null, note: null, latitude: null, longitude: null, location_captured_at: null, updated_at: now };
    const parsedBare = crewMemberStatusResponseSchema.parse(wire(bare));
    assert.equal(parsedBare.username, undefined);
    assert.equal(parsedBare.latitude, null);
  });

  it('crewActivityEntryResponseSchema parses an activity feed row', () => {
    const row = { id: 'act-1', crew_id: 'crew-1', user_id: 'user-1', type: 'poll-created', detail: 'Where to meet?', created_at: new Date(), username: 'alice' };
    const parsed = crewActivityEntryResponseSchema.parse(wire(row));
    assert.equal(parsed.type, 'poll-created');
    // detail-less event → null still parses.
    assert.equal(crewActivityEntryResponseSchema.parse(wire({ ...row, detail: null })).detail, null);
  });

  it('notificationPrefsResponseSchema parses the get() shape (0/1 ints, nullable DND)', () => {
    // Default (no-row) shape: every toggle is the integer 1, DND null.
    const defaults = { userId: 'user-1', crewUpdates: 1, setReminders: 1, scheduleChanges: 1, lineupDrops: 1, crewReformed: 1, wrapReady: 1, crewMeetingPoints: 1, crewPolls: 1, crewMoney: 1, crewRides: 1, crewNudges: 1, mustSeeReminderMinutes: null, dndStart: null, dndEnd: null, dndTimeZone: null };
    const parsed = notificationPrefsResponseSchema.parse(wire(defaults));
    assert.equal(parsed.crewUpdates, 1);
    assert.equal(parsed.dndStart, null);
    // Saved row with opt-outs (0) and a DND window.
    const saved = { ...defaults, crewUpdates: 0, crewPolls: 0, mustSeeReminderMinutes: 15, dndStart: '23:00', dndEnd: '08:00' };
    assert.equal(notificationPrefsResponseSchema.parse(wire(saved)).dndStart, '23:00');
    assert.equal(notificationPrefsResponseSchema.parse(wire(saved)).mustSeeReminderMinutes, 15);
  });

  it('authEnvelopeResponseSchema parses cookie (no tokens) + body-token envelopes', () => {
    const user = serializePublicUser({ id: 'user-1', username: 'alice' });
    // Cookie path: user only.
    const cookieEnv = authEnvelopeResponseSchema.parse(wire({ user }));
    assert.equal(cookieEnv.token, undefined);
    assert.equal(cookieEnv.user.username, 'alice');
    // Body-token path (native): token + refreshToken present.
    const bodyEnv = authEnvelopeResponseSchema.parse(wire({ user, token: 'sess', refreshToken: 'rt' }));
    assert.equal(bodyEnv.refreshToken, 'rt');
  });
});

describe('schemas: one password max length (100) and one message', () => {
  const MSG = 'Password must be at most 100 characters';
  const messages = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
    r.success ? [] : r.error!.issues.map((i) => i.message);

  it('register rejects 101 chars with the shared message', () => {
    const pw = 'a'.repeat(101);
    const r = schemas.register.safeParse({
      username: 'testuser', password: pw, confirmPassword: pw,
      dateOfBirth: '1995-01-01', tosAccepted: true, email: 'testuser@example.com',
    });
    assert.ok(messages(r).length > 0 && messages(r).every((m) => m === MSG));
  });

  it('reset-password rejects 101 chars with the shared message on both fields', () => {
    const pw = 'a'.repeat(101);
    const r = schemas.resetPasswordPublic.safeParse({ token: 't', newPassword: pw, confirmPassword: pw });
    assert.ok(messages(r).length > 0 && messages(r).every((m) => m === MSG));
    const paths = r.success ? [] : r.error.issues.map((i) => i.path[0]);
    assert.ok(paths.includes('newPassword') && paths.includes('confirmPassword'));
  });

  it('reset-password accepts exactly 100 chars', () => {
    const pw = 'a'.repeat(100);
    assert.ok(schemas.resetPasswordPublic.safeParse({ token: 't', newPassword: pw, confirmPassword: pw }).success);
  });
});
