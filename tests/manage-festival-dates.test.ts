import type { TestServer } from './_boot-server';
import 'dotenv/config';
/**
 * GET /manage/festivals names each festival's first and last dated day (owner decision R6-249), and still
 * lists only the festivals of the member's own organizations. Runs the real app on the throwaway test database.
 */

import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { skip } from './_test-schema';

const h: any = skip ? null : await import('./_integration-helpers');
const o: any = skip ? null : await import('./_organizer-helpers');

const servers: TestServer[] = [];
afterEach(async () => {
  while (servers.length > 0) await servers.pop()?.close();
});

describe('manage festival list dates', { skip }, () => {
  test('returns startDate and endDate from the dated days, null without any, and only for the member\'s organizations', async () => {
    const server = await h.startServer({ AUTH_RATE_LIMIT_MAX: 1000 });
    servers.push(server);
    const users = await o.seedScenario(server);
    const day = (festivalId: string, index: number, date: string) =>
      o.sql(server, 'INSERT INTO festival_days (festival_id, day_index, label, date) VALUES ($1, $2, $3, $4)', [festivalId, index, `Day ${index + 1}`, date]);
    await day('f-a', 0, '2027-05-02');
    await day('f-a', 1, '2027-05-01');
    await day('f-a', 2, '');
    await day('f-a-live', 0, '');
    await day('f-b', 0, '2027-06-01');

    const res = await o.as(server, users.ownerA.token).get('/api/v1/manage/festivals');
    assert.equal(res.status, 200);
    const byId = new Map<string, any>(res.body.data.map((f: any) => [f.id, f]));
    assert.deepEqual([byId.get('f-a').startDate, byId.get('f-a').endDate], ['2027-05-01', '2027-05-02']);
    assert.deepEqual([byId.get('f-a-live').startDate, byId.get('f-a-live').endDate], [null, null]);
    assert.equal(byId.has('f-b'), false, 'another organization is not listed');
  });
});
