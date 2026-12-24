/**
 * Tests: linking a provider identity when a parallel link lands first. The Google/Apple route and the Discord
 * redeem route follow the same rule, so every case runs against both. The stores are mocks, because the race
 * (the lookup misses, then the insert hits a unique index) cannot be timed against a real database.
 */

import assert from 'node:assert/strict';
import { before, describe, mock, test } from 'node:test';
import express from 'express';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from 'jose';
import request from 'supertest';

import { sha256base64url } from '../lib/oauth/discord';
import { sendError, sendSuccess, ErrorCodes } from '../lib/response';
import createIdentityRoutes from '../routes/identities';
import createDiscordOAuthRoutes from '../routes/oauth-discord';

const AUDIENCE = 'link-test.apps.googleusercontent.com';
const SUBJECT = 'subject-1';
const VERIFIER = 'app-verifier';

let privateKey: CryptoKey;
let jwks: JWTVerifyGetKey;

before(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }] });
});

const identityOf = (userId: string, provider: string) => ({
  id: `identity-${userId}`,
  userId,
  provider,
  subject: SUBJECT,
  email: 'fan@example.com',
  isPrivateEmail: false,
  createdAt: '2026-01-01T00:00:00.000Z',
});

const uniqueViolation = () => Object.assign(new Error('duplicate key'), { code: '23505' });

/** `lookups` answers findBySubject in call order; `createError` makes the insert fail. */
function setup(provider: 'google' | 'discord', lookups: Array<string | null>, createError?: Error) {
  const pass = (_req: any, _res: any, next: any) => next();
  const copy = (from: string, to: string) => () => (req: any, _res: any, next: any) => {
    req[to] = req[from];
    next();
  };
  const identities = {
    findBySubject: mock.fn(async () => {
      const owner = lookups.shift() ?? null;
      return owner ? identityOf(owner, provider) : null;
    }),
    create: mock.fn(async (input: any) => {
      if (createError) throw createError;
      return identityOf(input.userId, provider);
    }),
    touch: mock.fn(async () => {}),
    markTokenUsed: async () => true,
    takeState: async () => ({
      outcome: 'linked',
      userId: 'me',
      subject: SUBJECT,
      email: 'fan@example.com',
      emailVerified: true,
      platform: 'app',
      appChallenge: sha256base64url(VERIFIER),
      sessionHash: 'hashed-session',
    }),
  };
  const deps: any = {
    express,
    config: { OAUTH_GOOGLE_ENABLED: true, OAUTH_DISCORD_ENABLED: true, GOOGLE_WEB_CLIENT_ID: AUDIENCE },
    log: { info: mock.fn(), warn() {}, error() {} },
    stores: { identities },
    oauth: { jwks },
    userAuth: (req: any, _res: any, next: any) => {
      req.user = { userId: 'me' };
      next();
    },
    requireRecentAuth: pass,
    rateLimit: () => pass,
    validate: copy('body', 'validatedBody'),
    validateParams: copy('params', 'validatedParams'),
    validateQuery: copy('query', 'validatedQuery'),
    schemas: {},
    sendSuccess,
    sendError,
    ErrorCodes,
    setNoStore() {},
    hashSessionToken: (t: string) => `hashed-${t}`,
    resolveUserRequestSession: async () => ({ token: 'session', session: { userId: 'me' } }),
  };
  const app = express();
  app.use(express.json());
  app.use(provider === 'google' ? createIdentityRoutes(deps) : createDiscordOAuthRoutes(deps));
  return { app, identities, log: deps.log };
}

async function link(app: any, provider: 'google' | 'discord') {
  if (provider === 'discord') {
    return request(app).post('/oauth/discord/redeem').send({ code: 'result-code', app_verifier: VERIFIER });
  }
  const idToken = await new SignJWT({ iss: 'https://accounts.google.com', aud: AUDIENCE, sub: SUBJECT, email: 'Fan@Example.com' })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setExpirationTime('10m')
    .sign(privateKey);
  return request(app).post('/identities/google').send({ idToken });
}

for (const provider of ['google', 'discord'] as const) {
  describe(`linking a ${provider} identity`, () => {
    const linkedBody = {
      provider,
      email: 'fan@example.com',
      isPrivateEmail: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const expectedBody = provider === 'google' ? linkedBody : { status: 'linked', identity: linkedBody };

    test('a new link is created once and answers 201', async () => {
      const { app, identities, log } = setup(provider, [null]);
      const res = await link(app, provider);
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.deepEqual(res.body.data, expectedBody);
      const input = identities.create.mock.calls[0]!.arguments[0];
      assert.equal(input.userId, 'me');
      assert.equal(input.subject, SUBJECT);
      assert.equal(input.email, 'fan@example.com');
      assert.equal(identities.touch.mock.calls.length, 0);
      assert.deepEqual(log.info.mock.calls.map((c: any) => c.arguments), [['identity:linked', { userId: 'me', provider }]]);
    });

    test('a parallel link by the same user answers 200 with that identity', async () => {
      const { app, identities, log } = setup(provider, [null, 'me'], uniqueViolation());
      const res = await link(app, provider);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(res.body.data, expectedBody);
      assert.equal(identities.touch.mock.calls.length, 1);
      assert.equal(log.info.mock.calls.length, 0);
    });

    test('a parallel link by another account answers 409 and touches nothing', async () => {
      const { app, identities } = setup(provider, [null, 'someone-else'], uniqueViolation());
      const res = await link(app, provider);
      assert.equal(res.status, 409);
      assert.equal(res.body.error.code, 'IDENTITY_LINKED_ELSEWHERE');
      assert.equal(identities.touch.mock.calls.length, 0);
    });

    test('a user who already has the provider answers 409', async () => {
      const { app } = setup(provider, [null, null], uniqueViolation());
      const res = await link(app, provider);
      assert.equal(res.status, 409);
      assert.equal(res.body.error.code, 'PROVIDER_ALREADY_LINKED');
      assert.equal(res.body.error.message, 'You already linked an account from this provider. Unlink it first.');
    });

    test('any other insert error is not read as a conflict', async () => {
      const { app, identities } = setup(provider, [null], new Error('db down'));
      const res = await link(app, provider);
      assert.equal(res.status, 500);
      assert.equal(identities.findBySubject.mock.calls.length, 1);
    });
  });
}
