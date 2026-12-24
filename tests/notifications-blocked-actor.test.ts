/**
 * notificationService.send() with an actorId (SR-68): a push caused by a member the recipient blocked writes no
 * inbox row and sends nothing. An SOS still reaches a member who blocked the raiser, but never a member the raiser
 * blocked (owner decision 3). No database.
 */
import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';

import { createSendService } from '../lib/notifications/send.js';
import { createCrewNotifier } from '../lib/notifications/crew-notify.js';

// blocks holds "blocker:blocked" pairs.
function service(blocks: string[], hasBlocked?: (a: string, b: string) => Promise<boolean>) {
  const insert = mock.fn(async (_row: Record<string, unknown>) => null);
  const messaging = { send: mock.fn(async () => 'msg-id') };
  const svc = createSendService({
    stores: {
      notificationPrefs: { get: mock.fn(async () => null) },
      deviceTokens: {
        listByUser: mock.fn(async () => [{ token: 't'.repeat(40), platform: 'android' }]),
        unregister: mock.fn(async () => {}),
      },
      notificationCounts: { getByUser: mock.fn(async () => []), increment: mock.fn(async () => {}) },
      notificationLog: { insert },
      moderation: { hasBlocked: hasBlocked ?? (async (blocker: string, blocked: string) => blocks.includes(`${blocker}:${blocked}`)) },
    },
    config: { PUBLIC_ORIGIN: 'https://festie.us' },
    log: { info() {}, warn() {}, error() {}, debug() {} },
    messaging,
    retryQueue: { enqueue() {} },
  });
  return { svc, insert, messaging };
}

const REMINDER = { userId: 'blocker', type: 'crew_update', title: 'Settle-up reminder', body: 'pest sent a reminder', data: {} };
const SOS = { type: 'crew_sos', title: 'SOS', body: 'help', data: {} };

describe('send() with actorId', () => {
  it('a settle-up reminder from a member the recipient blocked writes no inbox row and sends nothing', async () => {
    const { svc, insert, messaging } = service(['blocker:pest']);
    const out = await svc.send({ ...REMINDER, actorId: 'pest' });
    assert.deepEqual(out, { sent: 0, reason: 'blocked' });
    assert.equal(insert.mock.callCount(), 0);
    assert.equal(messaging.send.mock.callCount(), 0);
  });

  it('the same reminder from anyone else, or with no actor, is delivered', async () => {
    const { svc } = service(['blocker:pest']);
    assert.equal((await svc.send({ ...REMINDER, actorId: 'friend' })).sent, 1);
    assert.equal((await svc.send(REMINDER)).sent, 1);
  });

  it('an SOS from a member the recipient blocked still writes the inbox row and sends', async () => {
    const { svc, insert } = service(['blocker:pest']);
    const out = await svc.send({ ...SOS, userId: 'blocker', actorId: 'pest' });
    assert.equal(out.sent, 1);
    assert.ok(insert.mock.calls.some((c) => c.arguments[0].platform === 'inbox'));
  });

  it('an SOS never reaches a member the raiser blocked', async () => {
    const { svc, insert } = service(['raiser:pest']);
    assert.deepEqual(await svc.send({ ...SOS, userId: 'pest', actorId: 'raiser' }), { sent: 0, reason: 'blocked' });
    assert.equal(insert.mock.callCount(), 0);
  });

  it('a failed block lookup delivers', async () => {
    const { svc } = service([], async () => {
      throw new Error('db down');
    });
    assert.equal((await svc.send({ ...SOS, userId: 'm1', actorId: 'raiser' })).sent, 1);
  });
});

describe('crew digest with a blocked actor', () => {
  it("drops the blocked actor's items from that member's digest only", async () => {
    const send = mock.fn(async (_msg: any) => ({ sent: 1 }));
    const notifier = createCrewNotifier({
      stores: {
        crews: {
          getById: async () => ({ name: 'Crew' }),
          getMembers: async () => [{ userId: 'blocker' }, { userId: 'other' }, { userId: 'pest' }],
        },
        moderation: { blockedIds: async (id: string) => (id === 'blocker' ? ['pest'] : []) },
      },
      notificationService: { send },
      log: { warn() {} },
      windowMs: 60_000,
    });
    notifier.queue({ crewId: 'c1', actorId: 'pest', kind: 'poll', text: 'New poll: where?' });
    await notifier.flushAll();
    const recipients = send.mock.calls.map((c) => c.arguments[0].userId).sort();
    assert.deepEqual(recipients, ['other']);
  });

  it("a timed poll close skips the members who blocked its author, not the author", async () => {
    const send = mock.fn(async (_msg: any) => ({ sent: 1 }));
    const notifier = createCrewNotifier({
      stores: {
        crews: {
          getById: async () => ({ name: 'Crew' }),
          getMembers: async () => [{ userId: 'blocker' }, { userId: 'other' }, { userId: 'pest' }],
        },
        moderation: { blockedIds: async (id: string) => (id === 'blocker' ? ['pest'] : []) },
      },
      notificationService: { send },
      log: { warn() {} },
      windowMs: 60_000,
    });
    notifier.queue({ crewId: 'c1', actorId: null, authorId: 'pest', kind: 'poll', text: '"where?" — Ended with no votes' });
    await notifier.flushAll();
    const recipients = send.mock.calls.map((c) => c.arguments[0].userId).sort();
    assert.deepEqual(recipients, ['other', 'pest']);
  });
});
