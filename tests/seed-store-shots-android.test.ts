// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import test from 'node:test';
import assert from 'node:assert/strict';
import { localNow, todaySchedule } from '../scripts/staging/seed-demo-festival';
import { planCapture } from '../scripts/staging/seed-store-shots-android';

test('planCapture finds a zone and a seed instant for every hour of the day', () => {
  for (let hour = 0; hour < 24; hour++) {
    const capture = new Date(Date.UTC(2026, 10, 30, hour, 7));
    const plan = planCapture(capture);
    // The seed reads its "now" as a New York wall clock; it must equal the festival zone's clock.
    assert.deepEqual(localNow(plan.seedNow), { date: plan.date, minute: plan.minute }, `hour ${hour}`);
    assert.doesNotThrow(() => todaySchedule(plan.minute), `hour ${hour}`);
    // The hero starts 30 minutes before the seed minute: 10 to 15 minutes before the capture.
    const captureMinute = localNow(capture, plan.timeZone).minute + (capture.getUTCMinutes() % 5);
    const sinceHeroStart = captureMinute - (plan.minute - 30);
    assert.ok(sinceHeroStart >= 10 && sinceHeroStart < 15, `hour ${hour}: hero started ${sinceHeroStart} min before the capture`);
  }
});

test('planCapture holds across the New York daylight-saving change', () => {
  const plan = planCapture(new Date('2027-03-14T06:50:00Z'));
  assert.deepEqual(localNow(plan.seedNow), { date: plan.date, minute: plan.minute });
});
