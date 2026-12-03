import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import express from 'express';
import request from 'supertest';

import { hasBlockedWord } from '../lib/helpers/name-filter.js';
import { schemas, validate } from '../lib/schemas.js';

describe('name filter', () => {
  test('blocks words, case, leetspeak, separators and spaced letters', () => {
    for (const n of ['fuck', 'FUCK you', 'Sh1t', '$hit', 'n1gg3r', 'f.u.c.k', 'f_u_c_k', 'the-bitch', 'cunt99', 'F U C K',
      'ｆｕｃｋ', 'fück', 'FUCK!', 'f*u*c*k', 'b17ch', 'a$$hole', '@sshole']) {
      assert.equal(hasBlockedWord(n), true, n);
    }
  });

  test('passes ordinary names and Scunthorpe cases', () => {
    for (const n of ['Scunthorpe', 'Essex', 'assassin', 'classic', 'Shitake Fan', 'Dick Smith', 'Night Owls', 'Crew 4 Life', 'A B', 'Cassandra', 'Zoë', 'Ångström']) {
      assert.equal(hasBlockedWord(n), false, n);
    }
  });

  test('crew create and register reject a blocked name with 400 and the actionable message', async () => {
    const app = express();
    app.use(express.json());
    app.post('/crews', validate(schemas.crewCreate), (_req, res) => res.json({ ok: true }));
    app.post('/register', validate(schemas.register), (_req, res) => res.json({ ok: true }));

    const crew = await request(app).post('/crews').send({ name: 'Fuck Crew', festivalId: 'f1' });
    assert.equal(crew.status, 400);
    assert.match(JSON.stringify(crew.body), /Pick a different name: this one contains a word we don't allow\./);
    assert.equal((await request(app).post('/crews').send({ name: 'Night Owls', festivalId: 'f1' })).status, 200);

    const reg = await request(app).post('/register').send({
      username: 'n1gger', password: 'Str0ngTest!Pw', email: 'a@example.com', dateOfBirth: '1990-01-01', tosAccepted: true,
    });
    assert.equal(reg.status, 400);
    assert.match(JSON.stringify(reg.body), /Pick a different name/);
  });
});
