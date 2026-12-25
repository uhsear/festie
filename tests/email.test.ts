import { statSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { describe, it, mock } from 'node:test';
import { NOTIFICATION_TYPE_ROWS } from '../packages/shared/src/utils/notificationSettings.js';
import { emailColors, emailColorsDark } from '../lib/design-css.js';
import { MARKETING_EMAIL_TYPES, unsubscribeSecret, unsubscribeToken, verifyUnsubscribeToken, sendEmail, sendPasswordResetEmail, sendVerificationEmail, sendWrapReadyEmail, sendLineupDropEmail, sendCrewReformEmail, sendEmailChangeConfirmEmail, sendEmailChangeNoticeEmail, sendEmailChangedEmail, sendSetTimesOutEmail, sendDaysOutEmail, sendPublishDecisionEmail, sendOrganizationMemberEmail, sendOrganizationStatusEmail, sendPolicyNoticeEmail, verifyEmailUrl } from '../lib/email.js';
import { buildReportNoticeHtml } from '../lib/moderation-email.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function createMockClient(sendFn?: any) {
  return {
    emails: {
      send: sendFn || mock.fn(async () => ({ data: { id: 'msg-123' }, error: null })),
    },
  };
}

function createMockLog() {
  return {
    info: mock.fn(),
    warn: mock.fn(),
    error: mock.fn(),
    debug: mock.fn(),
  };
}

function createMockConfig(overrides: any = {}) {
  return {
    RESEND_API_KEY: 'test-api-key',
    EMAIL_FROM: 'Festie <test@festie.us>',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// sendEmail
// ---------------------------------------------------------------------------

describe('email: sendEmail', () => {
  it('returns false and logs warning when RESEND_API_KEY is not configured', async () => {
    const log = createMockLog();
    const result = await sendEmail({
      to: 'user@example.com',
      subject: 'Test',
      html: '<p>Hi</p>',
      text: 'Hi',
      config: { RESEND_API_KEY: '' },
      log,
    });
    assert.equal(result, false);
    assert.equal(log.warn.mock.callCount(), 1);
  });

  it('logs an error, not a warning, when RESEND_API_KEY is missing in production', async () => {
    const log = createMockLog();
    const result = await sendEmail({
      to: 'user@example.com',
      subject: 'Test',
      html: '<p>Hi</p>',
      text: 'Hi',
      config: { RESEND_API_KEY: '', NODE_ENV: 'production' },
      log,
    });
    assert.equal(result, false);
    assert.equal(log.error.mock.callCount(), 1);
    assert.equal(log.warn.mock.callCount(), 0);
  });

  it('returns false when config has no RESEND_API_KEY key at all', async () => {
    const log = createMockLog();
    const result = await sendEmail({
      to: 'user@example.com',
      subject: 'Test',
      html: '<p>Hi</p>',
      text: 'Hi',
      config: {},
      log,
    });
    assert.equal(result, false);
  });

  it('logs email:sent at info with the Resend id and type, and never the recipient, subject or body', async () => {
    const log = createMockLog();
    const sendMock = mock.fn(async () => ({ data: { id: 'msg-sent-1' }, error: null }));
    const ok = await sendPasswordResetEmail({
      to: 'private-person@example.com',
      username: 'privateperson',
      resetUrl: 'https://festie.test/reset?token=secret',
      config: createMockConfig(),
      log,
      _client: createMockClient(sendMock),
    });
    assert.equal(ok, true);
    const sent = log.info.mock.calls.filter((c: any) => c.arguments[0] === 'email:sent');
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0]!.arguments[1], { id: 'msg-sent-1', type: 'password_reset' });
    assert.equal(log.debug.mock.callCount(), 0);
    const logged = JSON.stringify([...log.info.mock.calls, ...log.warn.mock.calls, ...log.error.mock.calls, ...log.debug.mock.calls]);
    assert.ok(!logged.includes('private-person'), 'the address must not be logged');
    assert.ok(!logged.includes('Reset your Festie password'), 'the subject must not be logged');
    assert.ok(!logged.includes('secret'), 'the body must not be logged');
  });

  it('suppresses duplicate sends within the idempotency window', async () => {
    const log = createMockLog();
    const sendMock = mock.fn(async () => ({ data: { id: 'msg-1' }, error: null }));
    const _client = createMockClient(sendMock);
    const config = createMockConfig();

    // First send should go through
    const first = await sendEmail({
      to: 'dup@example.com', subject: 'Dup Test',
      html: '<p>Hi</p>', text: 'Hi', config, log, _client,
    });
    assert.equal(first, true);

    // Second send with same to+subject should be suppressed
    const second = await sendEmail({
      to: 'dup@example.com', subject: 'Dup Test',
      html: '<p>Hi again</p>', text: 'Hi again', config, log, _client,
    });
    assert.equal(second, true); // returns true (suppressed, not error)
    assert.equal(sendMock.mock.callCount(), 1, 'Resend.send called only once');
  });

  it('shares the idempotency guard through Redis and falls back to memory when Redis errors', async () => {
    const store = new Map<string, string>();
    const redis = {
      exists: async (k: string) => (store.has(k) ? 1 : 0),
      set: async (k: string, v: string) => { store.set(k, v); return 'OK'; },
    };
    const sendMock = mock.fn(async () => ({ data: { id: 'msg-1' }, error: null }));
    const base = { to: 'redis-dup@example.com', subject: 'Redis Dup', html: '<p>x</p>', text: 'x', config: createMockConfig(), log: createMockLog(), _client: createMockClient(sendMock) };

    assert.equal(await sendEmail({ ...base, redis }), true);
    assert.equal(await sendEmail({ ...base, redis }), true);
    assert.equal(sendMock.mock.callCount(), 1, 'second send suppressed via Redis');
    assert.equal(store.size, 1, 'the dedupe key was written to Redis');
    assert.ok([...store.keys()].every((k) => !k.includes('redis-dup')), 'recipient must not appear in the Redis key');

    const brokenCalls = { exists: 0, set: 0 };
    const broken = {
      exists: async () => { brokenCalls.exists++; throw new Error('down'); },
      set: async () => { brokenCalls.set++; throw new Error('down'); },
    };
    const fb = { ...base, to: 'fallback-dup@example.com', redis: broken };
    assert.equal(await sendEmail(fb), true);
    assert.equal(await sendEmail(fb), true);
    assert.equal(sendMock.mock.callCount(), 2, 'memory fallback suppresses the repeat');
    assert.equal(brokenCalls.exists, 2, 'Redis was consulted before falling back');
    assert.equal(brokenCalls.set, 1, 'Redis write was attempted before falling back');
  });

  it('never suppresses a message sent with dedupe:false', async () => {
    // The email-change security alert has a constant recipient AND a constant
    // subject, so the (to + subject) idempotency guard let an attacker mint
    // three change links a minute while the victim got one alert per five
    // minutes. Alerts opt out; every send must reach the provider.
    const log = createMockLog();
    const sendMock = mock.fn(async () => ({ data: { id: 'msg-1' }, error: null }));
    const _client = createMockClient(sendMock);
    const config = createMockConfig();
    const alert = {
      to: 'victim@example.com',
      subject: 'Security alert: Festie email change requested',
      html: '<p>alert</p>',
      text: 'alert',
      config,
      log,
      _client,
      dedupe: false,
    };

    for (let i = 0; i < 3; i++) assert.equal(await sendEmail(alert), true);
    assert.equal(sendMock.mock.callCount(), 3, 'every security alert must be delivered');
  });

  it('a dedupe:false send does not poison the guard for ordinary mail', async () => {
    // Opting out skips recording as well as checking, so an alert can never
    // swallow a later ordinary message to the same address and subject.
    const log = createMockLog();
    const sendMock = mock.fn(async () => ({ data: { id: 'msg-1' }, error: null }));
    const _client = createMockClient(sendMock);
    const config = createMockConfig();
    const base = { to: 'shared@example.com', subject: 'Shared Subject', html: '<p>x</p>', text: 'x', config, log, _client };

    assert.equal(await sendEmail({ ...base, dedupe: false }), true);
    assert.equal(await sendEmail(base), true);
    assert.equal(sendMock.mock.callCount(), 2, 'the exempt send must not have been recorded');
  });

  it('returns false and logs error when Resend returns an error response', async () => {
    const log = createMockLog();
    const sendMock = mock.fn(async () => ({
      data: null,
      error: { message: 'Invalid API key' },
    }));
    const _client = createMockClient(sendMock);
    const config = createMockConfig();

    const result = await sendEmail({
      to: 'err@example.com', subject: 'Error Test',
      html: '<p>Hi</p>', text: 'Hi', config, log, _client,
    });
    assert.equal(result, false);
    assert.equal(log.error.mock.callCount(), 1);
  });

  it('returns false and logs error when Resend throws an exception', async () => {
    const log = createMockLog();
    const sendMock = mock.fn(async () => { throw new Error('Network timeout'); });
    const _client = createMockClient(sendMock);
    const config = createMockConfig();

    const result = await sendEmail({
      to: 'throw@example.com', subject: 'Throw Test',
      html: '<p>Hi</p>', text: 'Hi', config, log, _client,
    });
    assert.equal(result, false);
    assert.equal(log.error.mock.callCount(), 1);
  });

  it('never passes the recipient or subject to the logger', async () => {
    const log = createMockLog();
    const base = { to: 'pii@example.com', subject: 'Hello PiiName', html: '<p>x</p>', text: 'x' };
    const run = (config: any, send: any) =>
      sendEmail({ ...base, config, log, _client: createMockClient(mock.fn(send)) });

    await run(createMockConfig({ RESEND_API_KEY: '' }), async () => ({}));
    await run(createMockConfig(), async () => ({ data: { id: 'm1' }, error: null }));
    await run(createMockConfig(), async () => ({ data: { id: 'm1' }, error: null })); // duplicate
    await run(createMockConfig(), async () => ({ data: null, error: { message: 'bad' } }));
    await run(createMockConfig(), async () => { throw new Error('boom'); });

    const calls = [log.warn, log.error, log.debug].flatMap((fn: any) => fn.mock.calls);
    assert.ok(calls.length >= 4);
    for (const call of calls) {
      assert.doesNotMatch(JSON.stringify(call.arguments), /pii@example\.com|PiiName/);
    }
  });
});

// ---------------------------------------------------------------------------
// sendPasswordResetEmail
// ---------------------------------------------------------------------------

describe('email: sendPasswordResetEmail', () => {
  it('preheader names the action, not the username', async () => {
    const send = mock.fn(async () => ({ data: { id: 'm' }, error: null }));
    await sendPasswordResetEmail({ to: 'p@example.com', username: 'alice', resetUrl: 'https://festie.test/r', config: createMockConfig(), log: createMockLog(), _client: createMockClient(send) });
    const html = (send.mock.calls as any[])[0].arguments[0].html;
    assert.ok(/opacity:0">Choose a new password\. This link expires in \d+ minutes?\.(?:&zwnj;&nbsp;)+<\/span>/.test(html));
  });

  it('returns false when API key is missing (graceful degradation)', async () => {
    const log = createMockLog();
    const result = await sendPasswordResetEmail({
      to: 'user@example.com',
      username: 'alice',
      resetUrl: 'https://festie.us/reset/abc123',
      config: {},
      log,
    });
    assert.equal(result, false);
  });

  it('builds correct email content with password reset details', async () => {
    const log = createMockLog();
    let capturedArgs: any = null;
    const sendMock = mock.fn(async (args: any) => {
      capturedArgs = args;
      return { data: { id: 'msg-reset' }, error: null };
    });
    const _client = createMockClient(sendMock);
    const config = createMockConfig();

    await sendPasswordResetEmail({
      to: 'reset@example.com',
      username: 'alice',
      resetUrl: 'https://festie.us/reset/token123',
      config,
      log,
      _client,
    });

    assert.ok(capturedArgs, 'Resend.send should have been called');
    assert.deepEqual(capturedArgs.to, ['reset@example.com']);
    assert.equal(capturedArgs.subject, 'Reset your Festie password');
    assert.ok(capturedArgs.html.includes('alice'), 'HTML should contain username');
    assert.ok(capturedArgs.html.includes('https://festie.us/reset/token123'), 'HTML should contain reset URL');
    assert.ok(capturedArgs.html.includes('Reset password'), 'HTML should contain button label');
    assert.ok(capturedArgs.html.includes('60 minutes'), 'HTML should mention expiry');
    assert.ok(capturedArgs.text.includes('alice'), 'Plain text should contain username');
    assert.ok(capturedArgs.text.includes('https://festie.us/reset/token123'), 'Plain text should contain reset URL');
    assert.equal(capturedArgs.from, 'Festie <test@festie.us>');
  });

  it('escapes HTML in username to prevent XSS', async () => {
    const log = createMockLog();
    let capturedArgs: any = null;
    const sendMock = mock.fn(async (args: any) => {
      capturedArgs = args;
      return { data: { id: 'msg-xss' }, error: null };
    });
    const _client = createMockClient(sendMock);
    const config = createMockConfig();

    await sendPasswordResetEmail({
      to: 'xss@example.com',
      username: '<script>alert(1)</script>',
      resetUrl: 'https://festie.us/reset/token',
      config,
      log,
      _client,
    });

    assert.ok(capturedArgs);
    assert.ok(!capturedArgs.html.includes('<script>alert(1)</script>'),
      'Raw script tag should be escaped in HTML');
    assert.ok(capturedArgs.html.includes('&lt;script&gt;'));
  });
});

// ---------------------------------------------------------------------------
// sendVerificationEmail
// ---------------------------------------------------------------------------

describe('email: sendVerificationEmail', () => {
  it('returns false when API key is missing (graceful degradation)', async () => {
    const log = createMockLog();
    const result = await sendVerificationEmail({
      to: 'user@example.com',
      username: 'bob',
      verifyUrl: 'https://festie.us/verify/abc',
      config: {},
      log,
    });
    assert.equal(result, false);
  });

  it('builds correct email content with verification details', async () => {
    const log = createMockLog();
    let capturedArgs: any = null;
    const sendMock = mock.fn(async (args: any) => {
      capturedArgs = args;
      return { data: { id: 'msg-verify' }, error: null };
    });
    const _client = createMockClient(sendMock);
    const config = createMockConfig();

    await sendVerificationEmail({
      to: 'verify@example.com',
      username: 'bob',
      verifyUrl: 'https://festie.us/verify/token456',
      config,
      log,
      _client,
    });

    assert.ok(capturedArgs, 'Resend.send should have been called');
    assert.deepEqual(capturedArgs.to, ['verify@example.com']);
    assert.equal(capturedArgs.subject, 'Verify your Festie email');
    assert.ok(capturedArgs.html.includes('bob'), 'HTML should contain username');
    assert.ok(capturedArgs.html.includes('https://festie.us/verify/token456'), 'HTML should contain verify URL');
    assert.ok(capturedArgs.html.includes('>Confirm email</a>'), 'HTML should contain button label');
    assert.ok(capturedArgs.html.includes('24 hours'), 'HTML should mention expiry');
    assert.ok(capturedArgs.text.includes('bob'), 'Plain text should contain username');
    assert.ok(capturedArgs.text.includes('https://festie.us/verify/token456'), 'Plain text should contain verify URL');
  });

  it('escapes HTML in username to prevent XSS', async () => {
    const log = createMockLog();
    let capturedArgs: any = null;
    const sendMock = mock.fn(async (args: any) => {
      capturedArgs = args;
      return { data: { id: 'msg-xss2' }, error: null };
    });
    const _client = createMockClient(sendMock);
    const config = createMockConfig();

    await sendVerificationEmail({
      to: 'xss2@example.com',
      username: 'A&B<C>',
      verifyUrl: 'https://festie.us/verify/t',
      config,
      log,
      _client,
    });

    assert.ok(capturedArgs);
    assert.ok(capturedArgs.html.includes('A&amp;B&lt;C&gt;'),
      'Username with special chars should be escaped in HTML body');
  });

  it('uses default EMAIL_FROM when not configured', async () => {
    const log = createMockLog();
    let capturedArgs: any = null;
    const sendMock = mock.fn(async (args: any) => {
      capturedArgs = args;
      return { data: { id: 'msg-from' }, error: null };
    });
    const _client = createMockClient(sendMock);
    // Config with API key but no EMAIL_FROM
    const config = { RESEND_API_KEY: 'test-key' };

    await sendVerificationEmail({
      to: 'from@example.com',
      username: 'charlie',
      verifyUrl: 'https://festie.us/verify/t',
      config,
      log,
      _client,
    });

    assert.ok(capturedArgs);
    assert.equal(capturedArgs.from, 'Festie <no-reply@festie.us>',
      'Should use default from address');
  });
});

// ---------------------------------------------------------------------------
// re-engagement emails
// ---------------------------------------------------------------------------

// The footer must quote a setting the user can find, so it reads the shared settings row labels.
function rowLabel(key: string) {
  const row = NOTIFICATION_TYPE_ROWS.find((r) => r.key === key);
  assert.ok(row, key);
  return row.label;
}

describe('email: token-bearing mail is never deduplicated', () => {
  // A route that issues a new token invalidates the old one, so a suppressed second send would leave only a dead link.
  const base = { username: 'u', config: createMockConfig({ PUBLIC_ORIGIN: 'https://festie.test' }), log: createMockLog() };
  const cases: Array<[string, any, any]> = [
    ['password reset', sendPasswordResetEmail, { resetUrl: 'https://festie.test/r' }],
    ['verification', sendVerificationEmail, { verifyUrl: 'https://festie.test/v' }],
    ['email change confirm', sendEmailChangeConfirmEmail, { verifyUrl: 'https://festie.test/c' }],
  ];
  for (const [name, fn, extra] of cases) {
    it(`${name}: two sends within 5 minutes both reach the provider`, async () => {
      const send = mock.fn(async () => ({ data: { id: 'm' }, error: null }));
      const input = { ...base, ...extra, to: `${name.replace(/ /g, '')}-dedupe@example.com`, _client: createMockClient(send) };
      assert.equal(await fn(input), true);
      assert.equal(await fn(input), true);
      assert.equal(send.mock.callCount(), 2);
    });
  }
});

describe('email: layout and copy', () => {
  it('the card is fluid (max-width, not a fixed 480 table) and the page has a title', async () => {
    const send = mock.fn(async () => ({ data: { id: 'm' }, error: null }));
    await sendVerificationEmail({ to: 'layout@example.com', username: 'u', verifyUrl: 'https://festie.test/v', config: createMockConfig(), log: createMockLog(), _client: createMockClient(send) });
    const { html } = (send.mock.calls as any[])[0].arguments[0];
    assert.doesNotMatch(html, /width="480"/);
    assert.match(html, /max-width:480px/);
    assert.match(html, /<title>Festie: Confirm your email<\/title>/);
  });

  it('the crew re-form fallback link lands on the crew screen', async () => {
    const send = mock.fn(async () => ({ data: { id: 'm' }, error: null }));
    const config = createMockConfig({ PUBLIC_ORIGIN: 'https://festie.test', SESSION_SECRET: 's', EMAIL_POSTAL_ADDRESS: 'PO Box 1' });
    await sendCrewReformEmail({ to: 'cr@example.com', userId: 'user-1', username: 'u', crewName: 'Crew', config, log: createMockLog(), _client: createMockClient(send) });
    const msg = (send.mock.calls as any[])[0].arguments[0];
    assert.ok(msg.text.includes('Join the crew: https://festie.test/crew\n'));
    assert.ok(msg.text.includes('Crew is back together. Jump in.'));
    assert.match(msg.html, /<h1 [^>]*>Crew is back together<\/h1>/);
    assert.ok(msg.html.includes('>Jump in.</p>'));
  });

  it('a declined publish note reads as one sentence with a single period', async () => {
    const send = mock.fn(async () => ({ data: { id: 'm' }, error: null }));
    await sendPublishDecisionEmail({ to: 'o@example.com', organizationName: 'Org', festivalName: 'Fest', decision: 'declined', note: 'Add the stage names.', config: createMockConfig(), log: createMockLog(), _client: createMockClient(send) });
    const { text } = (send.mock.calls as any[])[0].arguments[0];
    assert.ok(text.includes('Note from Festie: Add the stage names.\n'));
    assert.ok(!text.includes('..'));
  });
});

describe('email: re-engagement senders', () => {
  const base = { to: 'u@example.com', userId: 'user-1', username: 'u', festivalName: 'Fest', festivalId: 'f1', crewName: 'Crew', crewId: 'c1' };
  const POSTAL = 'PO Box 1 & Co, Orlando, FL 32801';
  const marketingConfig = (extra: any = {}) => createMockConfig({ PUBLIC_ORIGIN: 'https://festie.test', SESSION_SECRET: 'test-secret', EMAIL_POSTAL_ADDRESS: POSTAL, ...extra });
  const cases: Array<[string, any, string]> = [
    ['wrap ready', sendWrapReadyEmail, rowLabel('wrapReady')],
    ['lineup drop', sendLineupDropEmail, rowLabel('lineupDrops')],
    ['crew reform', sendCrewReformEmail, rowLabel('crewReformed')],
    ['set times out', sendSetTimesOutEmail, rowLabel('lineupDrops')],
    ['days out', sendDaysOutEmail, rowLabel('lineupDrops')],
  ];
  const url = `https://festie.test/api/v1/auth/unsubscribe?token=${encodeURIComponent(unsubscribeToken('user-1', 'test-secret'))}`;
  for (const [name, fn, label] of cases) {
    it(`${name}: one-click List-Unsubscribe headers, unsubscribe link, settings line and postal address`, async () => {
      const send = mock.fn(async () => ({ data: { id: 'm' }, error: null }));
      const ok = await fn({ ...base, to: `${name.replace(' ', '')}@example.com`, config: marketingConfig(), log: createMockLog(), _client: createMockClient(send) });
      assert.equal(ok, true);
      const msg = (send.mock.calls as any[])[0].arguments[0];
      assert.equal(msg.headers['List-Unsubscribe'], `<${url}>`);
      assert.equal(msg.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
      const sentence = `You get this email because "${label}" is on in your Festie notification settings.`;
      assert.ok(msg.html.includes(sentence));
      assert.ok(msg.html.includes(`href="${url}"`));
      assert.ok(msg.html.includes('href="https://festie.test/account"'));
      assert.ok(msg.html.includes('PO Box 1 &amp; Co, Orlando, FL 32801'), 'html escaped');
      assert.ok(msg.text.includes(`Turn off lineup, crew and Wrap emails and alerts in one click: ${url}`));
      assert.ok(msg.text.endsWith('\nPO Box 1 & Co, Orlando, FL 32801'), 'text plain');
    });

    it(`${name}: not sent without EMAIL_POSTAL_ADDRESS, a signing secret or a user id`, async () => {
      for (const [extra, input] of [
        [{ EMAIL_POSTAL_ADDRESS: '' }, {}],
        [{ EMAIL_POSTAL_ADDRESS: '   ' }, {}],
        [{ SESSION_SECRET: '' }, {}],
        [{}, { userId: undefined }],
      ] as Array<[any, any]>) {
        const send = mock.fn(async () => ({ data: { id: 'm' }, error: null }));
        const ok = await fn({ ...base, ...input, config: marketingConfig(extra), log: createMockLog(), _client: createMockClient(send) });
        assert.equal(ok, false);
        assert.equal(send.mock.calls.length, 0);
      }
    });
  }

  it('sendEmail refuses a marketing type that lacks the postal address or the one-click header', async () => {
    for (const type of MARKETING_EMAIL_TYPES) {
      for (const [config, headers] of [
        [createMockConfig({ EMAIL_POSTAL_ADDRESS: POSTAL }), { 'List-Unsubscribe': '<https://x>' }],
        [createMockConfig({ EMAIL_POSTAL_ADDRESS: POSTAL }), undefined],
        [createMockConfig(), { 'List-Unsubscribe': '<https://x>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }],
      ] as Array<[any, any]>) {
        const send = mock.fn(async () => ({ data: { id: 'm' }, error: null }));
        const ok = await sendEmail({ to: 'g@example.com', subject: `s-${type}`, html: 'h', text: 't', headers, type, config, log: createMockLog(), _client: createMockClient(send) });
        assert.equal(ok, false, type);
        assert.equal(send.mock.calls.length, 0, type);
      }
    }
  });

  it('signs the link with EMAIL_UNSUBSCRIBE_SECRET when set, so rotating SESSION_SECRET keeps old links valid', async () => {
    const send = mock.fn(async () => ({ data: { id: 'm' }, error: null }));
    const config = marketingConfig({ EMAIL_UNSUBSCRIBE_SECRET: 'unsub-secret' });
    assert.equal(await sendLineupDropEmail({ ...base, to: 'sep@example.com', config, log: createMockLog(), _client: createMockClient(send) }), true);
    const link = (send.mock.calls as any[])[0].arguments[0].headers['List-Unsubscribe'].slice(1, -1);
    const token = decodeURIComponent(new URL(link).searchParams.get('token') ?? '');
    assert.equal(verifyUnsubscribeToken(token, 'unsub-secret'), 'user-1');
    assert.equal(verifyUnsubscribeToken(token, 'test-secret'), null);
    assert.equal(unsubscribeSecret(config), 'unsub-secret');
    assert.equal(unsubscribeSecret(marketingConfig()), 'test-secret', 'falls back to SESSION_SECRET');
  });

  it('transactional mail is unchanged: no postal address needed and no List-Unsubscribe header', async () => {
    const send = mock.fn(async () => ({ data: { id: 'm' }, error: null }));
    const ok = await sendPasswordResetEmail({ to: 'tx@example.com', username: 'u', resetUrl: 'https://festie.test/reset', config: createMockConfig(), log: createMockLog(), _client: createMockClient(send) });
    assert.equal(ok, true);
    assert.equal((send.mock.calls as any[])[0].arguments[0].headers, undefined);
  });
});

describe('email: unsubscribe token', () => {
  it('round-trips the user id and is stable', () => {
    const token = unsubscribeToken('user-1', 's3cret');
    assert.equal(token, unsubscribeToken('user-1', 's3cret'));
    assert.equal(verifyUnsubscribeToken(token, 's3cret'), 'user-1');
  });

  it('rejects a forged signature, another user, another secret and malformed input', () => {
    const token = unsubscribeToken('user-1', 's3cret');
    const sig = token.slice(token.lastIndexOf('.') + 1);
    assert.equal(verifyUnsubscribeToken(`user-2.${sig}`, 's3cret'), null);
    assert.equal(verifyUnsubscribeToken(`user-1.${sig.slice(0, -1)}x`, 's3cret'), null);
    assert.equal(verifyUnsubscribeToken(token, 'other'), null);
    assert.equal(verifyUnsubscribeToken(token, ''), null);
    for (const bad of [undefined, null, '', 'nodot', '.sig', 42, ['a.b']]) assert.equal(verifyUnsubscribeToken(bad, 's3cret'), null);
  });
});

// ---------------------------------------------------------------------------
// T32: account emails (change confirm, alerts, expiry text, contrast)
// ---------------------------------------------------------------------------

function captureClient() {
  const send = mock.fn(async (_args: any) => ({ data: { id: 'm' }, error: null }));
  const sent = () => (send.mock.calls as any[]).map((c) => c.arguments[0]);
  return { _client: createMockClient(send), send, sent };
}

describe('email: sendEmailChangeConfirmEmail', () => {
  it('confirms the new address with the configured lifetime, not a signup welcome', async () => {
    const { _client, sent } = captureClient();
    const ok = await sendEmailChangeConfirmEmail({
      to: 'confirm48@example.com',
      username: '<b>eve</b>',
      verifyUrl: 'https://festie.us/api/v1/auth/verify-email?token=t',
      config: createMockConfig({ EMAIL_VERIFY_TOKEN_TTL_HOURS: 48 }),
      log: createMockLog(),
      _client,
    });
    assert.equal(ok, true);
    const msg = sent()[0];
    assert.equal(msg.subject, 'Confirm your new Festie email');
    assert.ok(msg.html.includes('Confirm new email'));
    assert.ok(msg.html.includes('48 hours'));
    assert.ok(msg.text.includes('48 hours'));
    assert.ok(msg.text.includes('Confirm your new email: https://festie.us/api/v1/auth/verify-email?token=t'));
    assert.ok(!msg.html.includes('Thanks for signing up'));
    assert.ok(!msg.text.includes('Thanks for signing up'));
    assert.ok(msg.html.includes('&lt;b&gt;eve&lt;/b&gt;'));
    assert.ok(!msg.html.includes('<b>eve</b>'));
    assert.ok(msg.html.includes('Your account email stays the same.'));
  });
});

describe('email: verifyEmailUrl', () => {
  it('points at the web confirm page, not the consuming API route', () => {
    assert.equal(verifyEmailUrl({ PUBLIC_ORIGIN: 'https://festie.us' }, 'abc'), 'https://festie.us/verify-email?token=abc');
  });
});

describe('email: verification expiry text', () => {
  it('says "1 hour" when the lifetime is one hour', async () => {
    const { _client, sent } = captureClient();
    await sendVerificationEmail({
      to: 'ttl1@example.com',
      username: 'bob',
      verifyUrl: 'https://festie.us/verify/t',
      config: createMockConfig({ EMAIL_VERIFY_TOKEN_TTL_HOURS: 1 }),
      log: createMockLog(),
      _client,
    });
    const msg = sent()[0];
    assert.ok(msg.html.includes('works for 1 hour.'));
    assert.ok(msg.text.includes('works for 1 hour.'));
    assert.ok(!msg.html.includes('24 hours'));
  });
});

describe('email: sendEmailChangeNoticeEmail', () => {
  const NOT_ME = "This wasn't me";

  it('with resetUrl: offers a reset link that cancels the change', async () => {
    const { _client, sent } = captureClient();
    const resetUrl = 'https://festie.us/reset-password?token=abc';
    await sendEmailChangeNoticeEmail({ to: 'old1@example.com', resetUrl, config: createMockConfig(), log: createMockLog(), _client });
    const msg = sent()[0];
    assert.ok(msg.html.includes(NOT_ME));
    assert.ok(msg.html.includes(resetUrl));
    assert.ok(msg.html.includes('That cancels the change and signs out every device.'));
    assert.ok(msg.text.includes(`Not you? Set a new password: ${resetUrl}\nThat cancels the change and signs out every device.`));
    assert.ok(!msg.text.includes('button'));
    assert.ok(msg.html.includes('>Someone asked to change the email on your Festie account.&zwnj;&nbsp;'));
    assert.ok(!msg.html.includes('change your password now'));
  });

  it('without resetUrl: keeps the old advice and has no button', async () => {
    const { _client, sent } = captureClient();
    await sendEmailChangeNoticeEmail({ to: 'old2@example.com', config: createMockConfig(), log: createMockLog(), _client });
    const msg = sent()[0];
    assert.ok(msg.html.includes('change your password now'));
    assert.ok(!msg.html.includes(NOT_ME));
    assert.ok(!msg.html.includes('<a href'));
  });
});

describe('email: sendEmailChangedEmail', () => {
  it('is never deduplicated: two sends in a row both reach the provider', async () => {
    const { _client, send, sent } = captureClient();
    const args = { to: 'old3@example.com', config: createMockConfig(), log: createMockLog(), _client };
    assert.equal(await sendEmailChangedEmail(args), true);
    assert.equal(await sendEmailChangedEmail(args), true);
    assert.equal(send.mock.callCount(), 2);
    const msg = sent()[0];
    assert.equal(msg.subject, 'Your Festie email was changed');
    assert.ok(msg.html.includes('Every device is signed out.'));
    assert.ok(msg.html.includes('support@festie.us'));
  });
});

describe('email: password reset names the username', () => {
  it('states the username in HTML and text', async () => {
    const { _client, sent } = captureClient();
    await sendPasswordResetEmail({
      to: 'named@example.com',
      username: 'dana',
      resetUrl: 'https://festie.us/reset-password?token=t',
      config: createMockConfig(),
      log: createMockLog(),
      _client,
    });
    const msg = sent()[0];
    assert.ok(msg.html.includes(`Your username is <strong style="color:${emailColors.text}">dana</strong>.`));
    assert.ok(!msg.html.includes('Hey '), 'the username appears once');
    assert.ok(msg.text.includes('Your username is dana.'));
  });
});

describe('email: readable footer and fallback text', () => {
  it('uses the muted token, not the faint rgba greys', async () => {
    const { _client, sent } = captureClient();
    await sendPasswordResetEmail({
      to: 'contrast@example.com',
      username: 'u',
      resetUrl: 'https://festie.us/reset-password?token=t',
      config: createMockConfig(),
      log: createMockLog(),
      _client,
    });
    const { html } = sent()[0];
    assert.ok(html.includes(`color:${emailColors.textMuted};font-size:14px;line-height:1.5;margin:0">`), 'footer');
    assert.ok(html.includes(`color:${emailColors.textMuted};font-size:14px;line-height:1.5;margin:24px 0 0">`), 'link fallback line');
    assert.ok(!html.includes('rgba(255,255,255,0.3)'));
    assert.ok(!html.includes('rgba(255,255,255,0.4)'));
  });
});

describe('email: sendSetTimesOutEmail', () => {
  it('uses the set-times copy, links the festival and escapes the name', async () => {
    const send = mock.fn(async () => ({ data: { id: 'm' }, error: null }));
    const ok = await sendSetTimesOutEmail({
      to: 'u@example.com',
      userId: 'u1',
      username: '<b>u</b>',
      festivalName: 'EDC <Las Vegas>',
      festivalId: 'edc 27',
      config: createMockConfig({ PUBLIC_ORIGIN: 'https://festie.test', SESSION_SECRET: 's', EMAIL_POSTAL_ADDRESS: 'PO Box 1' }),
      log: createMockLog(),
      _client: createMockClient(send),
    });
    assert.equal(ok, true);
    const msg = (send.mock.calls as any[])[0].arguments[0];
    assert.equal(msg.subject, 'EDC <Las Vegas> set times are out');
    assert.ok(msg.html.includes(`<strong style="color:${emailColors.text}">EDC &lt;Las Vegas&gt;</strong> has its set times.`));
    assert.ok(msg.html.includes('Pick your sets and spot clashes.'));
    assert.ok(!/weekend/.test(msg.html + msg.text));
    assert.ok(msg.text.includes('Pick your sets and spot clashes.'));
    assert.ok(msg.html.includes('See the schedule'));
    assert.ok(msg.html.includes('https://festie.test/?festival=edc%2027'));
    assert.ok(!msg.html.includes('<b>u</b>'));
    assert.ok(msg.text.includes('Set times are out. EDC <Las Vegas> has its set times.'));
  });

  it('names the released days in the subject and body, and adds the admin note escaped', async () => {
    const send = mock.fn(async () => ({ data: { id: 'm' }, error: null }));
    await sendSetTimesOutEmail({
      to: 'u@example.com',
      userId: 'u1',
      username: 'u',
      festivalName: 'Wasteland',
      festivalId: 'wl-27',
      dayLabels: ['Friday', 'Saturday'],
      note: 'Gates at <noon>.',
      config: createMockConfig({ PUBLIC_ORIGIN: 'https://festie.test', SESSION_SECRET: 's', EMAIL_POSTAL_ADDRESS: 'PO Box 1' }),
      log: createMockLog(),
      _client: createMockClient(send),
    });
    const msg = (send.mock.calls as any[])[0].arguments[0];
    assert.equal(msg.subject, 'Wasteland: Friday and Saturday set times are out');
    assert.ok(msg.html.includes(`Friday and Saturday at <strong style="color:${emailColors.text}">Wasteland</strong> have their times.`));
    assert.ok(msg.html.includes('Gates at &lt;noon&gt;.'));
    assert.ok(msg.text.includes('Friday and Saturday at Wasteland have their times.'));
    assert.ok(msg.text.includes('Gates at <noon>.'));
  });
});

describe('email: sendDaysOutEmail', () => {
  it('uses the days copy, links the festival and escapes the name', async () => {
    const send = mock.fn(async () => ({ data: { id: 'm' }, error: null }));
    const ok = await sendDaysOutEmail({
      to: 'days@example.com',
      userId: 'u1',
      username: '<b>u</b>',
      festivalName: 'Wasteland <2027>',
      festivalId: 'wl 27',
      config: createMockConfig({ PUBLIC_ORIGIN: 'https://festie.test', SESSION_SECRET: 's', EMAIL_POSTAL_ADDRESS: 'PO Box 1' }),
      log: createMockLog(),
      _client: createMockClient(send),
    });
    assert.equal(ok, true);
    const msg = (send.mock.calls as any[])[0].arguments[0];
    assert.equal(msg.subject, 'Wasteland <2027> days are out');
    assert.ok(msg.html.includes(`See who plays which day at <strong style="color:${emailColors.text}">Wasteland &lt;2027&gt;</strong>. Set times come later.`));
    assert.ok(msg.html.includes('https://festie.test/?festival=wl%2027'));
    assert.ok(!msg.html.includes('<b>u</b>'));
    assert.ok(msg.text.includes('The days are out. See who plays which day at Wasteland <2027>. Set times come later.'));
  });
});

describe('email: sendLineupDropEmail copy', () => {
  const send = async (hasTimes?: boolean) => {
    const fn = mock.fn(async () => ({ data: { id: 'm' }, error: null }));
    // Both cases have one subject, so each has its own address: the guard against double mails would drop the second.
    await sendLineupDropEmail({ to: `lu-${hasTimes}@example.com`, userId: 'u1', username: 'u', festivalName: 'Fest', festivalId: 'f1', ...(hasTimes === undefined ? {} : { hasTimes }), config: createMockConfig({ PUBLIC_ORIGIN: 'https://festie.test', SESSION_SECRET: 's', EMAIL_POSTAL_ADDRESS: 'PO Box 1' }), log: createMockLog(), _client: createMockClient(fn) });
    return (fn.mock.calls as any[])[0].arguments[0];
  };

  it('with no timed set, neither body says picking and both promise a later alert', async () => {
    const msg = await send(false);
    assert.ok(!/\bpick/i.test(msg.html + msg.text + msg.subject));
    assert.ok(msg.html.includes(`See who plays at <strong style="color:${emailColors.text}">Fest</strong>. We tell you when set times are out.`));
    assert.ok(msg.text.includes('The lineup is out. See who plays at Fest. We tell you when set times are out.'));
    assert.ok(msg.html.includes('See the lineup'));
  });

  it('with timed sets, both bodies ask for picks', async () => {
    const msg = await send();
    assert.ok(msg.html.includes('</strong> has its lineup. Pick your sets.'));
    assert.ok(msg.text.includes('The lineup is out. Fest has its lineup. Pick your sets.'));
    assert.equal(msg.subject, 'Fest lineup is out');
  });
});

describe('email: marketing senders escape markup in html only', () => {
  it('festival name, crew name, day labels and admin note', async () => {
    const { _client, sent } = captureClient();
    const base = {
      to: 'esc@example.com',
      userId: 'u1',
      username: 'u',
      festivalName: '<i>Fest</i>',
      config: createMockConfig({ PUBLIC_ORIGIN: 'https://festie.test', SESSION_SECRET: 's', EMAIL_POSTAL_ADDRESS: 'PO Box 1' }),
      log: createMockLog(),
      _client,
    };
    await sendWrapReadyEmail(base);
    await sendLineupDropEmail(base);
    await sendDaysOutEmail(base);
    await sendSetTimesOutEmail({ ...base, dayLabels: ['<i>Fri</i>'], note: '<i>note</i>' });
    await sendCrewReformEmail({ ...base, crewName: '<i>Crew</i>' });
    assert.equal(sent().length, 5);
    for (const { html, text } of sent()) {
      assert.ok(!html.includes('<i>'), 'html escaped');
      assert.ok(html.includes('&lt;i&gt;Fest&lt;/i&gt;'));
      assert.ok(text.includes('<i>Fest</i>'), 'text plain');
    }
    const [, , , setTimes, crew] = sent();
    for (const raw of ['Fri', 'note']) {
      assert.ok(setTimes.html.includes(`&lt;i&gt;${raw}&lt;/i&gt;`));
      assert.ok(setTimes.text.includes(`<i>${raw}</i>`));
    }
    assert.ok(crew.html.includes('&lt;i&gt;Crew&lt;/i&gt;'));
    assert.ok(crew.text.includes('<i>Crew</i>'));
  });
});

describe('email: brand shell', () => {
  const config = createMockConfig();
  const sendAll = async () => {
    const { _client, sent } = captureClient();
    const base = { to: 'brand@example.com', config, log: createMockLog(), _client };
    await sendPasswordResetEmail({ ...base, username: 'u', resetUrl: 'https://festie.us/r?token=t' });
    await sendVerificationEmail({ ...base, username: 'u', verifyUrl: 'https://festie.us/v?token=t' });
    await sendEmailChangeConfirmEmail({ ...base, username: 'u', verifyUrl: 'https://festie.us/v?token=t' });
    await sendEmailChangeNoticeEmail({ ...base, resetUrl: 'https://festie.us/r?token=t' });
    await sendEmailChangedEmail(base);
    await sendPublishDecisionEmail({ ...base, organizationName: 'Org', festivalName: 'Fest', decision: 'approved', note: '' });
    return sent();
  };

  it('puts every template on solid token colours, the lockup and the pill button', async () => {
    const messages = await sendAll();
    assert.equal(messages.length, 6);
    for (const { html } of messages) {
      assert.ok(html.includes(`bgcolor="${emailColors.ground}"`), 'bgcolor attribute for clients that drop CSS');
      assert.ok(html.includes('<meta name="color-scheme" content="light dark">'));
      assert.ok(html.includes('<meta name="supported-color-schemes" content="light dark">'));
      assert.ok(/<img class="ft" src="https:\/\/festie\.us\/icons\/email-header-2\.png" width="400" height="88" alt="Festie"/.test(html));
      if (html.includes('<a href')) assert.ok(html.includes('border-radius:999px'), 'pill button');
      assert.ok(!/0a0a0f|e4e4e7|d4d4d8|a1a1aa|rgba\(/i.test(html), 'no legacy hex or rgba');
      assert.ok(!html.includes('text-align:center'), 'left-aligned');
    }
  });

  it('writes sentence-case button labels', async () => {
    const html = (await sendAll()).map((m) => m.html).join(' ');
    for (const label of ['Reset password', 'Confirm email', 'Confirm new email', "This wasn't me"]) assert.ok(html.includes(`>${label}</a>`), label);
  });

  it('is light inline and turns dark only through the dark-scheme block, which reaches every coloured piece', async () => {
    const messages = await sendAll();
    for (const { html } of messages) {
      const dark = /@media \(prefers-color-scheme:dark\)\{(.*)\}<\/style>/.exec(html)![1]!;
      const c = emailColorsDark;
      for (const rule of [
        `.fg{background:${c.ground}!important}`, `.fc{background:${c.card}!important}`, `.ft,.fb strong{color:${c.text}!important}`,
        `.fb,.fb p{color:${c.textSecondary}!important}`, `.fm,.fm a,.fb .fm{color:${c.textMuted}!important}`,
        `.fb .fl{color:${c.link}!important}`, `.fr{border-top-color:${c.ground}!important}`,
      ]) assert.ok(dark.includes(rule), rule);
      assert.ok(html.includes(`<body class="fg" bgcolor="${emailColors.ground}"`));
      assert.ok(html.includes(`<table role="presentation" class="fc" width="100%" cellpadding="0" cellspacing="0" bgcolor="${emailColors.card}"`));
      assert.ok(html.includes(`<h1 class="ft" style="margin:0;color:${emailColors.text};font-size:32px`), 'heading');
      assert.ok(html.includes(`<td class="fb" style="`), 'body text');
      assert.ok(html.includes(`<td class="fr" style="`), 'divider');
      assert.ok(html.includes(`<p class="fm" style="color:${emailColors.textMuted};font-size:14px;line-height:1.5;margin:0">`), 'footer');
      // With the style block dropped, no dark-scheme text or surface colour is left in the mail.
      const inline = html.replace(/<style>.*<\/style>/, '');
      for (const value of [c.card, c.text, c.textSecondary, c.textMuted]) assert.ok(!inline.includes(value), value);
    }
    const reset = messages[0].html;
    assert.ok(reset.includes(`<p class="fm" style="color:${emailColors.textMuted};font-size:14px;line-height:1.5;margin:24px 0 0">`), 'fallback line');
    assert.ok(reset.includes(`<p class="fl" style="color:${emailColors.link};`), 'fallback link');
    assert.ok(reset.includes(`color:${emailColors.accentInk};text-decoration:none;font-size:16px;line-height:20px;font-weight:700;padding:16px 34px`), 'button, 52 high');
    assert.match(reset, /<h1 class="ft" style="[^"]*font-family:'Clash Display','Arial Black','Segoe UI',Roboto,sans-serif">/);
  });

  it('ships the hosted header at 1200x264, aqua with a clear foot, under 10 KB, and keeps the one sent mails load', async () => {
    const { default: sharp } = await import('sharp');
    const file = fileURLToPath(new URL('../public/icons/email-header-2.png', import.meta.url));
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height], [1200, 264]);
    const alpha = (x: number, y: number) => data[(y * info.width + x) * 4 + 3];
    assert.equal(alpha(0, 0), 255, 'the cloth');
    assert.equal(alpha(0, info.height - 1), 0, 'clear below the wave');
    assert.ok(statSync(file).size < 10 * 1024);
    assert.ok(statSync(fileURLToPath(new URL('../public/icons/email-header.png', import.meta.url))).size > 0);
  });
});

describe('email: re-engagement senders dedupe through the Redis client they are given', () => {
  const config = createMockConfig({ PUBLIC_ORIGIN: 'https://festie.test', SESSION_SECRET: 's', EMAIL_POSTAL_ADDRESS: 'PO Box 1' });
  const senders: Array<[string, any]> = [
    ['wrap ready', sendWrapReadyEmail],
    ['lineup drop', sendLineupDropEmail],
    ['days out', sendDaysOutEmail],
    ['set times out', sendSetTimesOutEmail],
    ['crew reform', sendCrewReformEmail],
  ];
  for (const [name, sender] of senders) {
    it(`${name} checks and writes the Redis dedupe key`, async () => {
      const store = new Map<string, string>();
      const redis = {
        exists: async (k: string) => (store.has(k) ? 1 : 0),
        set: async (k: string, v: string) => { store.set(k, v); return 'OK'; },
      };
      const send = mock.fn(async () => ({ data: { id: 'm' }, error: null }));
      const args = { to: `redis-${name.replace(/ /g, '-')}@example.com`, userId: 'user-1', username: 'u', festivalName: 'F', festivalId: 'f1', crewName: 'C', config, log: createMockLog(), _client: createMockClient(send), redis };
      assert.equal(await sender(args), true);
      assert.equal(await sender(args), true);
      assert.equal(send.mock.callCount(), 1, 'second send suppressed via Redis');
      assert.equal(store.size, 1, 'the dedupe key was written to Redis');
    });
  }
});

describe('email: copy, accessibility and reply path', () => {
  it('reads the reset lifetime from config', async () => {
    const { _client, sent } = captureClient();
    await sendPasswordResetEmail({
      to: 'ttl@example.com',
      username: 'u',
      resetUrl: 'https://festie.test/r',
      config: createMockConfig({ RESET_TOKEN_TTL: 30 * 60_000 }),
      log: createMockLog(),
      _client,
    });
    assert.ok(sent()[0].html.includes('30 minutes'));
    assert.ok(sent()[0].text.includes('30 minutes'));
  });

  it('marks layout tables presentational and adds a preheader without the greeting', async () => {
    const { _client, sent } = captureClient();
    await sendVerificationEmail({
      to: 'a11y@example.com',
      username: 'u',
      verifyUrl: 'https://festie.test/v',
      config: createMockConfig(),
      log: createMockLog(),
      _client,
    });
    const { html, text } = sent()[0];
    assert.equal((html.match(/<table\b/g) || []).length, (html.match(/<table role="presentation"/g) || []).length);
    assert.match(html, /display:none[^>]*>Thanks for making a Festie account\./);
    assert.ok(html.includes("If you didn't create this account"));
    assert.ok(!html.includes('signing up') && !text.includes('signing up'));
  });

  it('sets Reply-To on transactional mail only', async () => {
    const { _client, sent } = captureClient();
    await sendVerificationEmail({ to: 'rt@example.com', username: 'u', verifyUrl: 'https://festie.test/v', config: createMockConfig(), log: createMockLog(), _client });
    assert.equal(sent()[0].replyTo, 'support@festie.us');
  });

  it('wrap-ready email uses the Festival Wrap name and a grammatical fallback', async () => {
    const { _client, sent } = captureClient();
    const config = createMockConfig({ PUBLIC_ORIGIN: 'https://festie.test', SESSION_SECRET: 'test-secret', EMAIL_POSTAL_ADDRESS: 'PO Box 1, Orlando, FL 32801' });
    const base = { to: 'w@example.com', username: 'u', festivalId: 'f1', config, log: createMockLog(), _client };
    await sendWrapReadyEmail({ ...base, userId: 'u1', festivalName: 'EDC' });
    await sendWrapReadyEmail({ ...base, userId: 'u2', festivalName: '' });
    const [named, unnamed] = sent();
    assert.equal(sent().length, 2);
    assert.equal(named.subject, 'EDC: your Wrap is ready');
    assert.ok(named.html.includes('Open your Wrap'));
    assert.ok(named.html.includes('<strong style="color:#') && named.html.includes('>EDC</strong> is over.'));
    assert.ok(named.text.includes('Your Wrap is ready. EDC is over. See your top sets, the crew highlights and your numbers.'));
    assert.ok(!/Festival Wrap/.test(named.html + named.text));
    assert.ok(!/wrap-up|recap/i.test(named.html + named.text));
    assert.equal(unnamed.subject, 'Your Wrap is ready');
  });
});

describe('email: every mail has the answer as its title', () => {
  const HI = 'Hey riley,';
  // Sends all 18 mails with one set of names. `sent()` keeps the order of ANSWERS.
  const sendAll = async (over: { username?: string; festivalName?: string; crewName?: string; organizationName?: string } = {}) => {
    const { _client, sent } = captureClient();
    const { username = 'riley', festivalName = 'Moonlit Orchard Fest 2027', crewName = 'Night Owls', organizationName = 'Demo Grounds' } = over;
    const config = createMockConfig({ PUBLIC_ORIGIN: 'https://festie.test', SESSION_SECRET: 's', EMAIL_POSTAL_ADDRESS: 'PO Box 1' });
    // The mails share one address, and two share a subject, so this store never reports a double.
    const redis = { exists: async () => 0, set: async () => 'OK' };
    const base = { to: 'answers@example.com', userId: 'u1', username, festivalName, crewName, organizationName, festivalId: 'f1', config, log: createMockLog(), _client, redis };
    const link = 'https://festie.test/verify-email?token=t';
    await sendVerificationEmail({ ...base, verifyUrl: link });
    await sendPasswordResetEmail({ ...base, resetUrl: link });
    await sendEmailChangeConfirmEmail({ ...base, verifyUrl: link });
    await sendEmailChangeNoticeEmail({ ...base, resetUrl: link });
    await sendEmailChangeNoticeEmail(base);
    await sendEmailChangedEmail(base);
    await sendLineupDropEmail(base);
    await sendLineupDropEmail({ ...base, hasTimes: false });
    await sendDaysOutEmail(base);
    await sendSetTimesOutEmail({ ...base, dayLabels: ['Saturday', 'Sunday'], note: 'Gates open at 2 PM on both days.' });
    await sendCrewReformEmail(base);
    await sendWrapReadyEmail(base);
    await sendOrganizationMemberEmail({ ...base, role: 'editor' });
    await sendOrganizationStatusEmail({ ...base, status: 'active' });
    await sendOrganizationStatusEmail({ ...base, status: 'suspended', reason: 'Payment details missing' });
    await sendPublishDecisionEmail({ ...base, decision: 'approved' });
    await sendPublishDecisionEmail({ ...base, decision: 'declined', note: 'Add the second day' });
    await sendPolicyNoticeEmail({ ...base, subject: 'Changes to the Festie Privacy Policy and Terms', text: 'One.\n\nTwo.' });
    return sent();
  };
  const plain = (html: string) => html.split('<').map((part, i) => (i === 0 ? part : part.slice(part.indexOf('>') + 1))).join('').replaceAll('&#39;', "'").replaceAll('&quot;', '"');

  // Subject, title and the paragraphs that both versions of the mail hold.
  const F = 'Moonlit Orchard Fest 2027';
  const ANSWERS: Array<[string, string, string[]]> = [
    ['Verify your Festie email', 'Confirm your email', [HI, 'Thanks for making a Festie account. This link works for 24 hours.']],
    ['Reset your Festie password', 'Reset your password', ['Your username is riley.', 'We got a request to reset your password. This link works for 60 minutes.', 'Not you? Ignore this email.']],
    ['Confirm your new Festie email', 'Confirm your new email', [HI, 'You asked to use this address for Festie. Your sign-in email changes when you confirm. This link works for 24 hours.']],
    ['Security alert: Festie email change requested', 'Someone asked to change your email', ['Nothing changes until the new address is confirmed.', 'Not you? Set a new password', 'That cancels the change and signs out every device. This link works for 24 hours.']],
    ['Security alert: Festie email change requested', 'Someone asked to change your email', ['Nothing changes until the new address is confirmed.', 'Not you? Open Festie and change your password now. That cancels the change and signs out every device.']],
    ['Your Festie email was changed', 'Your email was changed', ['Every device is signed out. Sign in with the new address from now on.', 'Not you? Write to support@festie.us right away.']],
    [`${F} lineup is out`, 'The lineup is out', [HI, `${F} has its lineup. Pick your sets.`]],
    [`${F} lineup is out`, 'The lineup is out', [HI, `See who plays at ${F}. We tell you when set times are out.`]],
    [`${F} days are out`, 'The days are out', [HI, `See who plays which day at ${F}. Set times come later.`]],
    [`${F}: Saturday and Sunday set times are out`, 'Set times are out', [HI, `Saturday and Sunday at ${F} have their times. Pick your sets and spot clashes.`, 'Gates open at 2 PM on both days.']],
    [`Night Owls is back together for ${F}`, 'Night Owls is back together', [HI, `Your crew is going to ${F}.`]],
    [`${F}: your Wrap is ready`, 'Your Wrap is ready', [HI, `${F} is over. See your top sets, the crew highlights and your numbers.`]],
    ['You were added to Demo Grounds on Festie', 'You are on the team', ['Demo Grounds added you on Festie as an editor.', 'Sign in with this email address, or make an account with it and confirm it. Then open Manage to see the festivals of your team.']],
    ['Your Festie organization is active again', 'Demo Grounds is active again', ['You can edit its festivals now.']],
    ['Your Festie organization is paused', 'Festie paused Demo Grounds', ["You can't edit its festivals until it is active again. Live festivals stay visible.", 'Reason: Payment details missing.']],
    [`${F} is live on Festie`, `${F} is live`, ['People can find it now. Open your festivals to copy the public link.']],
    [`Festie asked for changes to ${F}`, `${F} needs changes`, ['Note from Festie: Add the second day.', 'Edit your festival, then send it again.']],
    ['Changes to the Festie Privacy Policy and Terms', 'Policy update', ['One.', 'Two.']],
  ];

  it('has the approved subject, title and words, the same in HTML and in plain text, and never speaks of its button', async () => {
    const messages = await sendAll();
    assert.equal(messages.length, ANSWERS.length);
    messages.forEach(({ subject, html, text }, i) => {
      const [wantSubject, title, words] = ANSWERS[i]!;
      assert.equal(subject, wantSubject);
      assert.ok(html.includes(`>${title}</h1>`), title);
      const body = plain(html.slice(html.indexOf('</h1>')));
      for (const line of words) {
        assert.ok(body.includes(line), `HTML: ${line}`);
        assert.ok(text.includes(line), `text: ${line}`);
      }
      // The policy notice sends the text that staff wrote, and its subject names it.
      if (title !== 'Policy update') assert.ok(text.includes(title), `text holds the answer: ${title}`);
      if (/email change requested|email was changed/.test(subject)) assert.ok(text.includes('Festie will never ask you for your password by email.'), `${title}: warning in the plain text`);
      assert.doesNotMatch(html + text, /button/i);
      // Every link in the HTML version stands as an address too, for a mail app that shows no links.
      const button = /<a href="([^"]+)" style="display:inline-block/.exec(html)?.[1];
      if (button) assert.ok(html.includes(`Or open this link:</p>`) && html.includes(`margin:4px 0 0">${button}</p>`) && text.includes(button), `${title}: address`);
    });
  });

  it('greets a person with no name as "there", and leaves no hole in a sentence', async () => {
    for (const { html, text } of await sendAll({ username: '', festivalName: '', crewName: '' })) {
      const all = plain(html.slice(html.indexOf('</h1>'))) + text;
      assert.doesNotMatch(all, /undefined|null|Hey ,|username is|(?:\bat|\bto) \.|\s\./);
    }
    const [verify, reset] = await sendAll({ username: '' });
    assert.ok(verify.text.startsWith('Hey there,\n\nThanks'));
    assert.ok(reset.text.startsWith('We got a request'));
  });

  it('escapes a name in the title, in the head and in the body, and lets a long word break', async () => {
    const evil = '</title><i>x</i>';
    for (const { html } of await sendAll({ username: evil, festivalName: evil, crewName: evil, organizationName: evil })) {
      assert.ok(!html.includes('<i>'), 'escaped');
      assert.equal(html.split('</title>').length, 2);
      assert.match(html, /max-width:480px;[^"]*word-break:break-word"/);
    }
  });

  it('two releases give two subjects, so the guard against double mails keeps both', async () => {
    const { _client, sent } = captureClient();
    const base = { to: 'two-releases@example.com', userId: 'u1', username: 'riley', festivalName: F, festivalId: 'f1', config: createMockConfig({ PUBLIC_ORIGIN: 'https://festie.test', SESSION_SECRET: 's', EMAIL_POSTAL_ADDRESS: 'PO Box 1' }), log: createMockLog(), _client };
    await sendSetTimesOutEmail({ ...base, dayLabels: ['Friday'] });
    await sendSetTimesOutEmail({ ...base, dayLabels: ['Saturday'] });
    await sendSetTimesOutEmail({ ...base, dayLabels: ['Saturday'] });
    assert.deepEqual(sent().map((m) => m.subject), [`${F}: Friday set times are out`, `${F}: Saturday set times are out`]);
    assert.ok(sent()[0].text.includes(`Friday at ${F} has its times.`));
  });

  it('the staff mail about a report has the same frame and still names no person', () => {
    const report = { id: 'rep-1', reason: 'spam', reporterUsername: 'ann-b', reportedUsername: 'bob-c', details: 'he keeps texting me' };
    const html = buildReportNoticeHtml(report, 'https://festie.test/');
    assert.ok(html.includes('>A member was reported</h1>') && html.includes('>Report rep-1: spam.</p>') && html.includes('href="https://festie.test/admin"'));
    for (const kept of ['ann-b', 'bob-c', 'texting']) assert.ok(!html.includes(kept), kept);
  });
});

describe('email: space above the button', () => {
  it('uses one paragraph margin and the same space above the button in every mail group', async () => {
    const { _client, sent } = captureClient();
    const config = createMockConfig({ PUBLIC_ORIGIN: 'https://festie.test', SESSION_SECRET: 'test-secret', EMAIL_POSTAL_ADDRESS: 'PO Box 1, Orlando, FL 32801' });
    const base = { config, log: createMockLog(), _client };
    await sendPasswordResetEmail({ ...base, to: 'gap-reset@example.com', username: 'u', resetUrl: 'https://festie.test/r' });
    await sendPublishDecisionEmail({ ...base, to: 'gap-publish@example.com', organizationName: 'Org', festivalName: 'Fest', decision: 'declined', note: 'Add the second day' });
    await sendSetTimesOutEmail({ ...base, to: 'gap-times@example.com', userId: 'u1', username: 'u', festivalName: 'EDC', festivalId: 'f1', note: 'Gates open at noon.' });
    assert.equal(sent().length, 3);
    for (const { html } of sent()) {
      const [body, afterButton] = html.split('<td style="padding-top:8px">');
      assert.ok(afterButton?.includes(`bgcolor="${emailColors.accent}"`), 'the button sits inside the spacing cell');
      const styles = [...body!.split('class="fb"')[1]!.matchAll(/<p style="([^"]*)"/g)].map((m) => m[1]);
      assert.ok(styles.length >= 2);
      assert.deepEqual([...new Set(styles)], [`color:${emailColors.textSecondary};font-size:16px;line-height:1.6;margin:0 0 16px`]);
    }
  });
});
