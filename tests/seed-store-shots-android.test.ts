// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import test from 'node:test';
import assert from 'node:assert/strict';
import { TODAY, localNow, todaySchedule } from '../scripts/staging/seed-demo-festival';
import { captionFacts, fitDemoDay, planCapture } from '../scripts/staging/seed-store-shots-android';

const clock = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', month: '2-digit', day: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(at);

test('planCapture puts every frame at 9:41 PM in some zone, at most an hour before the given moment', () => {
  for (let step = 0; step < 24 * 4; step++) {
    const before = new Date(Date.UTC(2026, 10, 30, 0, step * 15 + 7, 31));
    const plan = planCapture(before);
    const behind = before.getTime() - plan.capture.getTime();
    assert.ok(behind >= 0 && behind < 61 * 60_000, `${before.toISOString()}: capture is ${behind / 60_000} min before`);
    assert.match(clock(plan.capture, plan.timeZone), /, 21:41$/, before.toISOString());
    // The device clock value is MMDDhhmmYYYY.ss of the same wall clock.
    const [month, day, year] = clock(plan.capture, plan.timeZone).split(',')[0]!.split('/');
    assert.equal(plan.deviceClock, `${month}${day}2141${year}.00`);
    // seedDemo reads its "now" as a New York wall clock: 10:00 PM on the festival date.
    assert.deepEqual(localNow(plan.seedNow), { date: plan.date, minute: 22 * 60 });
  }
});

test('planCapture holds across the New York daylight-saving change', () => {
  const plan = planCapture(new Date('2027-03-14T06:50:00Z'));
  assert.deepEqual(localNow(plan.seedNow), { date: plan.date, minute: 22 * 60 });
});

test('fitDemoDay keeps the demo day before midnight and puts the hero first among the live sets', () => {
  const today = TODAY.map((s) => [...s] as [string, string, number, number]);
  fitDemoDay(today);
  const captureOffset = -19; // 9:41 PM against the 10:00 PM seed minute
  const live = today.filter((s) => s[2] <= captureOffset && s[3] > captureOffset).sort((a, b) => a[2] - b[2]);
  assert.equal(live[0]?.[1], 'Ninth Floor Collective');
  assert.ok(today.every((s) => s[3] > s[2] && 22 * 60 + s[3] < 24 * 60));
  const overlap = (a: string, b: string) => {
    const [x, y] = [today.find((s) => s[1] === a)!, today.find((s) => s[1] === b)!];
    return Math.min(x[3], y[3]) - Math.max(x[2], y[2]);
  };
  assert.equal(overlap('Ninth Floor Collective', 'Cobalt Pantry'), 30);
  assert.ok(overlap('Quiet Anvil', 'Cobalt Pantry') <= 0);
  // The offline frame needs a whole Quiet Anvil card with one more card after it.
  const late = today.filter((s) => s[2] >= 60).sort((x, y) => x[2] - y[2]).map((s) => s[1]);
  assert.deepEqual(late, ['Orbit Kitchen', 'Quiet Anvil', 'Dust Ballet']);
});

test('captionFacts gives the clash minutes and the leave-at time the app shows', () => {
  const today = TODAY.map((s) => [...s] as [string, string, number, number]);
  fitDemoDay(today);
  // 9:30 PM to 10:45 PM against 10:15 PM to 11:20 PM, both Must, a measured 4 minute walk between
  // the two stage pins: 13 of the 26 free minutes stay with the first set.
  assert.deepEqual(captionFacts(today, '2026-11-30', 'Asia/Tokyo'), { clashMinutes: 30, leaveAt: '10:28 PM', walkEstimated: false });
});
