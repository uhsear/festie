import { afterEach, describe, test } from 'node:test';
import {
  assert,
  Pool,
  TRUSTED_MUTATION_HEADER,
  startServer,
  registerUser,
  joinFestivalProfile,
} from './_integration-helpers';

// Notes and reminders can travel as deltas, like picks, so a stale or offline device changes only
// the sets it names. Shipped app builds keep sending full maps and must behave as before.

let server: any;

afterEach(async () => {
  if (server) await server.close();
  server = undefined;
});

async function sql(text: string, params: any[] = []) {
  const pool = new Pool({ connectionString: server.databaseUrl });
  try {
    return (await pool.query(text, params)).rows;
  } finally {
    await pool.end();
  }
}

async function setup(name: string) {
  server = await startServer();
  const user = await registerUser(server, name);
  const profile = await joinFestivalProfile(server, user.token);
  const put = (body: any, token = user.token, headers: Record<string, string> = {}) =>
    server.request
      .put(`/api/v1/profiles/${profile.id}`)
      .set('x-user-token', token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .set(headers)
      .send(body);
  const stored = async () => {
    const rows = await sql('SELECT set_id, text FROM festival_profile_notes WHERE profile_id = $1', [profile.id]);
    const [json] = await sql('SELECT notes_json, reminders_json FROM festival_profiles WHERE id = $1', [profile.id]);
    const notes = Object.fromEntries(rows.map((r: any) => [r.set_id, r.text]));
    assert.deepEqual(json.notes_json, notes, 'notes_json mirrors the notes table');
    return { notes, reminders: json.reminders_json };
  };
  return { profile, put, stored };
}

describe('Note and reminder deltas', { concurrency: 1 }, () => {
  test('two devices each add an entry and both stay', async () => {
    const { put, stored } = await setup('nrd-two');
    await put({ noteDeltas: { 'set-a': 'phone' }, reminderDeltas: { 'set-a': 15 } }).expect(200);
    const res = await put({ noteDeltas: { 'set-b': 'web' }, reminderDeltas: { 'set-b': 30 } }).expect(200);

    assert.deepEqual(res.body.data.notes, { 'set-a': 'phone', 'set-b': 'web' });
    assert.deepEqual(res.body.data.reminders, { 'set-a': 15, 'set-b': 30 });
    assert.deepEqual(await stored(), {
      notes: { 'set-a': 'phone', 'set-b': 'web' },
      reminders: { 'set-a': 15, 'set-b': 30 },
    });
  });

  test('a replayed old delta does not erase newer entries', async () => {
    const { put, stored } = await setup('nrd-replay');
    const old = { noteDeltas: { 'set-a': 'queued' }, reminderDeltas: { 'set-a': 10 } };
    await put(old).expect(200);
    await put({ noteDeltas: { 'set-c': 'newer' }, reminderDeltas: { 'set-c': 30 } }).expect(200);
    await put(old).expect(200);

    assert.deepEqual(await stored(), {
      notes: { 'set-a': 'queued', 'set-c': 'newer' },
      reminders: { 'set-a': 10, 'set-c': 30 },
    });
  });

  test('concurrent deltas all land', async () => {
    const { profile, put, stored } = await setup('nrd-concurrent');
    // Hold the row so every write queues on the lock and then sees the writes that went before it.
    const pool = new Pool({ connectionString: server.databaseUrl });
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM festival_profiles WHERE id = $1 FOR UPDATE', [profile.id]);
      const writes = ['set-a', 'set-b', 'set-c'].map((id) =>
        put({ noteDeltas: { [id]: id }, reminderDeltas: { [id]: 15 } }).then((r: any) => r.status));
      await new Promise((resolve) => setTimeout(resolve, 500));
      await holder.query('COMMIT');
      assert.deepEqual(await Promise.all(writes), [200, 200, 200]);
    } finally {
      holder.release();
      await pool.end();
    }
    assert.deepEqual(await stored(), {
      notes: { 'set-a': 'set-a', 'set-b': 'set-b', 'set-c': 'set-c' },
      reminders: { 'set-a': 15, 'set-b': 15, 'set-c': 15 },
    });
  });

  test('null removes an entry, also for a set that is not in the lineup, and an empty note stays an empty note', async () => {
    const { profile, put, stored } = await setup('nrd-remove');
    await put({ notes: { 'set-a': 'x', 'set-b': 'y' }, reminders: { 'set-a': 15, 'set-b': 30 } }).expect(200);
    await sql(`UPDATE festival_profiles SET reminders_json = reminders_json || '{"gone-set": 10}' WHERE id = $1`, [profile.id]);

    await put({
      noteDeltas: { 'set-a': null, 'gone-set': null, 'set-b': '' },
      reminderDeltas: { 'set-a': null, 'gone-set': null },
    }).expect(200);
    assert.deepEqual(await stored(), { notes: { 'set-b': '' }, reminders: { 'set-b': 30 } });

    // The full map stores the empty note the same way.
    await put({ notes: { 'set-b': '' } }).expect(200);
    assert.deepEqual((await stored()).notes, { 'set-b': '' });
  });

  test('the 200-entry caps hold on the merged map, and edits and removals still work at the cap', async () => {
    const { profile, put, stored } = await setup('nrd-cap');
    await sql(
      `INSERT INTO festival_sets SELECT (jsonb_populate_record(s, jsonb_build_object('id', 'x' || n))).*
       FROM festival_sets s, generate_series(1, 199) n WHERE s.id = 'set-a'`,
    );
    await sql(
      `INSERT INTO festival_profile_notes (profile_id, set_id, text)
       SELECT $1, 'x' || n, 'n' FROM generate_series(1, 199) n UNION ALL SELECT $1, 'set-a', 'n'`,
      [profile.id],
    );
    await sql(
      `UPDATE festival_profiles SET
         notes_json = (SELECT jsonb_object_agg(set_id, text) FROM festival_profile_notes WHERE profile_id = $1),
         reminders_json = (SELECT jsonb_object_agg(set_id, 15) FROM festival_profile_notes WHERE profile_id = $1)
       WHERE id = $1`,
      [profile.id],
    );

    const notes = await put({ noteDeltas: { 'set-b': 'one more' } }).expect(400);
    assert.equal(notes.body.error.message, 'Maximum 200 notes per profile');
    const reminders = await put({ reminderDeltas: { 'set-b': 15 }, noteDeltas: { 'set-a': 'rolled back' } }).expect(400);
    assert.equal(reminders.body.error.message, 'Maximum 200 reminders per profile');
    assert.equal((await stored()).notes['set-a'], 'n', 'the note of a refused write is not kept');

    const edited = await put({ noteDeltas: { 'set-a': 'edit' }, reminderDeltas: { 'set-a': 30 } }).expect(200);
    assert.equal(edited.body.data.notes['set-a'], 'edit');
    assert.equal(edited.body.data.reminders['set-a'], 30);
    const removed = await put({ noteDeltas: { x1: null }, reminderDeltas: { x1: null } }).expect(200);
    assert.equal(Object.keys(removed.body.data.notes).length, 199);
    assert.equal(Object.keys(removed.body.data.reminders).length, 199);
  });

  test('an unknown set refuses a note, drops a reminder, and a crew: note key is dropped', async () => {
    const { put, stored } = await setup('nrd-unknown');
    await put({ noteDeltas: { 'set-a': 'keep' } }).expect(200);

    const res = await put({ noteDeltas: { 'set-b': 'no', 'gone-set': 'no' } }).expect(400);
    assert.equal(res.body.error.message, 'Note references an unknown set');
    await put({ reminderDeltas: { 'gone-set': 15, 'set-a': 15 } }).expect(200);
    await put({ noteDeltas: { 'crew:set-a': 'shared' } }).expect(200);
    await put({ noteDeltas: { 'crew:set-a': null, 'set-c': 'kept' } }).expect(200);

    assert.deepEqual(await stored(), { notes: { 'set-a': 'keep', 'set-c': 'kept' }, reminders: { 'set-a': 15 } });
  });

  test('refuses bad values and a stale If-Match, and changes nothing', async () => {
    const { put, stored } = await setup('nrd-invalid');
    const first = await put({ noteDeltas: { 'set-a': 'x' }, reminderDeltas: { 'set-a': 15 } }).expect(200);
    await put({ noteDeltas: { 'set-b': 'x'.repeat(1001) } }).expect(400);
    await put({ reminderDeltas: { 'set-b': 7 } }).expect(400);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await put({ noteDeltas: { 'set-c': 'z' } }).expect(200);
    await put({ noteDeltas: { 'set-a': 'stale' } }, undefined, { 'If-Match': first.headers['etag'] }).expect(409);

    assert.deepEqual(await stored(), { notes: { 'set-a': 'x', 'set-c': 'z' }, reminders: { 'set-a': 15 } });
  });

  // `noteBases` names the texts a note was typed over. A stored note that is none of them came from another device.
  const mine = (note: string | null, ...bases: string[]) => ({ noteDeltas: { 'set-a': note }, noteBases: { 'set-a': bases } });

  test('a note typed over an older text keeps the newer text of another device', async () => {
    const { put, stored } = await setup('nrd-both');
    const noteAfter = async (body: any) => {
      const res = await put(body).expect(200);
      assert.deepEqual((await stored()).notes, res.body.data.notes);
      return res.body.data.notes['set-a'];
    };
    assert.equal(await noteAfter(mine('one', '')), 'one');
    assert.equal(await noteAfter(mine('one. Meet Sam at 7:45', 'one')), 'one. Meet Sam at 7:45');
    // The computer still shows "one".
    assert.equal(await noteAfter(mine('one two', 'one')), 'one. Meet Sam at 7:45\n\none two');
    // The same write replayed adds nothing, and more typing changes only its own part.
    assert.equal(await noteAfter(mine('one two', 'one')), 'one. Meet Sam at 7:45\n\none two');
    assert.equal(await noteAfter(mine('one two three ', 'one', 'one two')), 'one. Meet Sam at 7:45\n\none two three');
    // Clearing the field takes back its own part only, and never a text it has not seen.
    assert.equal(await noteAfter(mine('', 'one', 'one two three')), 'one. Meet Sam at 7:45');
    assert.equal(await noteAfter(mine(null, 'one')), 'one. Meet Sam at 7:45');
    // Typed over the stored text, a note is replaced or removed as before.
    assert.equal(await noteAfter(mine('new', ' one. Meet Sam at 7:45 ')), 'new');
    assert.equal(await noteAfter(mine(null, 'new')), undefined);
    assert.equal(await noteAfter(mine('back', 'new')), 'back');
    // Two of its texts end the stored note, and the longer one is its whole part.
    await noteAfter({ noteDeltas: { 'set-a': 'phone\n\nlist\n\ntent' } });
    assert.equal(await noteAfter(mine('list\n\ntent, key', 'tent', 'list\n\ntent')), 'phone\n\nlist\n\ntent, key');
    // App builds from before noteBases still replace the note.
    assert.equal(await noteAfter({ noteDeltas: { 'set-a': 'old app' } }), 'old app');
  });

  test('two texts that do not fit in one note are refused, and nothing is lost', async () => {
    const { put, stored } = await setup('nrd-long');
    await put(mine('a'.repeat(600), '')).expect(200);
    const res = await put({ ...mine('b'.repeat(600), ''), reminderDeltas: { 'set-a': 15 } }).expect(409);
    assert.equal(res.body.error.code, 'NOTE_TOO_LONG');
    assert.deepEqual(await stored(), { notes: { 'set-a': 'a'.repeat(600) }, reminders: {} });
    await put(mine('b'.repeat(398), '', 'b'.repeat(600))).expect(200);
    assert.equal((await stored()).notes['set-a'], `${'a'.repeat(600)}\n\n${'b'.repeat(398)}`);
    await put({ noteBases: { 'set-a': ['x'] } }).expect(400);
  });

  test('a full map still replaces the whole map', async () => {
    const { put, stored } = await setup('nrd-full');
    await put({ noteDeltas: { 'set-a': 'x' }, reminderDeltas: { 'set-a': 15 } }).expect(200);
    await put({ notes: { 'set-b': 'y' }, reminders: { 'set-b': 30 } }).expect(200);
    assert.deepEqual(await stored(), { notes: { 'set-b': 'y' }, reminders: { 'set-b': 30 } });
  });

  test("a delta cannot touch another user's profile", async () => {
    const { put, stored } = await setup('nrd-owner');
    const mallory = await registerUser(server, 'nrd-mallory');
    await put({ noteDeltas: { 'set-a': 'x' } }, mallory.token).expect(403);
    await put({ reminderDeltas: { 'set-a': 15 } }, mallory.token).expect(403);
    assert.deepEqual(await stored(), { notes: {}, reminders: {} });
  });
});
