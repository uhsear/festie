import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { SUPPORT_INBOX, sendReportNoticeEmail } from '../lib/moderation-email.js';

const log = { info: mock.fn(), warn: mock.fn(), error: mock.fn(), debug: mock.fn() };
const report = { id: 'rep-42', reason: 'harassment' };

afterEach(() => mock.restoreAll());

describe('sendReportNoticeEmail', () => {
  it('skips the send and returns false when no Resend key is configured', async () => {
    const fetchStub = mock.method(globalThis, 'fetch', async () => new Response('{}'));
    const sent = await sendReportNoticeEmail({ report, config: { RESEND_API_KEY: '' }, log });
    assert.equal(sent, false);
    assert.equal(fetchStub.mock.callCount(), 0);
  });

  it('mails only the support inbox, with the report id and reason, keyed by report id', async () => {
    const fetchStub = mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ id: 'msg-1' }), { status: 200, headers: { 'content-type': 'application/json' } }));
    const sent = await sendReportNoticeEmail({ report, config: { RESEND_API_KEY: 're_test', EMAIL_FROM: 'Festie <t@festie.us>' }, log });
    assert.equal(sent, true);
    assert.equal(fetchStub.mock.callCount(), 1);
    const init = fetchStub.mock.calls[0]!.arguments[1] as RequestInit;
    const body = JSON.parse(String(init.body));
    assert.deepEqual(body.to, [SUPPORT_INBOX]);
    assert.equal(body.subject, 'Member report rep-42: harassment');
    assert.match(body.text, /^Report rep-42: harassment\./);
    assert.ok(body.html.includes('A member was reported</h1>'));
    assert.equal(new Headers(init.headers).get('Idempotency-Key'), 'moderation-report:rep-42');
  });

  it('returns false and logs when the provider rejects the send', async () => {
    mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ message: 'bad key', name: 'invalid_api_key' }), { status: 401, headers: { 'content-type': 'application/json' } }));
    const errors = mock.fn();
    const sent = await sendReportNoticeEmail({ report, config: { RESEND_API_KEY: 're_test' }, log: { ...log, error: errors } });
    assert.equal(sent, false);
    assert.equal(errors.mock.callCount(), 1);
  });
});
