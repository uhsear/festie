// PUT /profiles/:id derives its valid set ids and lineup ids once per festival object. The festival
// cache returns a new object after every invalidation, so a lineup edit must show at once.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import express from 'express';
import request from 'supertest';
import createProfilesRoutes from '../routes/profiles.js';

const noop = () => {};
const pass = (_req: any, _res: any, next: any) => next();

function makeFestival(setIds: string[], lineupIds: string[]) {
  return { id: 'fest-1', lineup: lineupIds.map((id) => ({ id })), days: [{ sets: setIds.map((id) => ({ id })) }] };
}

function setup() {
  let festival: any = makeFestival(['set-a', 'set-b'], ['lu-a']);
  const userReads: string[] = [];
  const profile = { id: 'p1', userId: 'u1', festivalId: 'fest-1' };
  const written: any[] = [];
  const deps: any = {
    express,
    log: { info: noop, warn: noop, error: noop },
    userAuth: (req: any, _res: any, next: any) => {
      req.user = { userId: 'u1' };
      next();
    },
    adminAuth: pass,
    setNoStore: noop,
    getFestivalById: async () => festival,
    getUserById: async (id: string) => {
      userReads.push(id);
      return { id };
    },
    normalizePickPayload: (picks: any) => ({ value: picks }),
    serializeOwnProfile: (p: any) => p,
    sendSuccess: (res: any, data: any) => res.json({ data }),
    sendError: (res: any, status: number, message: string) => res.status(status).json({ error: message }),
    ErrorCodes: {},
    rateLimit: () => pass,
    emitter: { profileUpdated: noop },
    schemas: {},
    validate: () => (req: any, _res: any, next: any) => {
      req.validatedBody = req.body;
      next();
    },
    validateParams: () => (req: any, _res: any, next: any) => {
      req.validatedParams = req.params;
      next();
    },
    validateQuery: () => pass,
    stores: {
      profiles: {
        getById: async () => profile,
        update: async (_id: string, fields: any) => {
          written.push(fields);
          return profile;
        },
      },
    },
  };
  const app = express();
  app.use(express.json());
  app.use(createProfilesRoutes(deps));
  return {
    written,
    userReads,
    setFestival: (next: any) => (festival = next),
    put: (body: any) => request(app).put('/p1').send(body),
  };
}

describe('PUT /profiles/:id lineup id sets', () => {
  test('a replaced festival object is read afresh: a new set is accepted and a removed set is rejected', async () => {
    const { put, setFestival, written } = setup();
    await put({ pickDeltas: { 'set-a': 'must' } }).expect(200);
    await put({ pickDeltas: { 'set-new': 'must' } }).expect(400);

    // What invalidateFestivalCache plus a lineup edit does: the next read returns a new object.
    setFestival(makeFestival(['set-b', 'set-new'], ['lu-new']));

    await put({ pickDeltas: { 'set-new': 'must' } }).expect(200);
    await put({ pickDeltas: { 'set-a': 'must' } }).expect(400);
    assert.equal(written.length, 2);
  });

  test('the same festival object keeps answering consistently across picks', async () => {
    const { put } = setup();
    for (let i = 0; i < 3; i++) {
      await put({ pickDeltas: { 'set-b': 'maybe' } }).expect(200);
      await put({ pickDeltas: { 'set-zzz': 'maybe' } }).expect(400);
    }
  });

  test('interest marks follow the replaced lineup', async () => {
    const { put, setFestival, written } = setup();
    await put({ interestAdd: ['lu-a', 'lu-new'] }).expect(200);
    assert.deepEqual(written.at(-1).interestAdd, ['lu-a']);

    setFestival(makeFestival(['set-a'], ['lu-new']));
    await put({ interestAdd: ['lu-a', 'lu-new'] }).expect(200);
    assert.deepEqual(written.at(-1).interestAdd, ['lu-new']);
  });

  test('a missing festival rejects every pick instead of throwing', async () => {
    const { put, setFestival } = setup();
    setFestival(null);
    await put({ pickDeltas: { 'set-a': 'must' } }).expect(400);
  });

  test('the user is read once per update', async () => {
    const { put, userReads } = setup();
    await put({ pickDeltas: { 'set-a': 'must' } }).expect(200);
    assert.deepEqual(userReads, ['u1']);
  });
});
