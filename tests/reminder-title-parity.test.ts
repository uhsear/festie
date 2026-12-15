// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { reminderPushTitle } from '../lib/reminder-scheduler.js';

// Mirrors reminderTitle in packages/mobile/hooks/useLocalReminders.ts (60 is "1 hour"); a 0 lead reads "starts now" on the server.
describe('server set-reminder push title', () => {
  it('matches the device wording for every lead', () => {
    assert.equal(reminderPushTitle('Aria', 60), 'Aria in 1 hour');
    assert.equal(reminderPushTitle('Aria', 15), 'Aria in 15 min');
    assert.equal(reminderPushTitle('Aria', 0), 'Aria starts now');
  });
});
