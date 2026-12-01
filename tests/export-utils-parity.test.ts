// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatMoney, formatTime, getInitials, timeToMinutes } from '../lib/helpers/export-utils.js';
import { getInitials as sharedInitials } from '../packages/shared/src/utils/colors.js';
import { formatTime as sharedFormatTime, timeToMinutes as sharedTimeToMinutes } from '../packages/shared/src/utils/format.js';
import { formatCents } from '../packages/shared/src/utils/money.js';

// The root backend cannot import @festie/shared at run time, so export-utils mirrors these helpers.
// Negative cents are not compared: the expense amount column has CHECK (amount > 0), and shared prints "$-3.20".
// This test is the drift guard, as constants-parity.test.ts is for the constants.
describe('export-utils ↔ @festie/shared helper parity', () => {
  it('getInitials matches, including emoji and spacing edge cases', () => {
    const names = ['Asir Khan', 'asir', 'a b c', '', ' Leading', 'Two  Spaces', '🎧 DJ', '😀😀 Party', 'Zoë Ünal', '👩‍🎤 Star', 'Ñandú'];
    for (const name of names) assert.equal(getInitials(name), sharedInitials(name), `getInitials(${JSON.stringify(name)})`);
  });

  it('getInitials never leaves a lone surrogate', () => {
    assert.equal(getInitials('🎧 DJ'), '🎧D');
    for (const name of ['😀😀 Party', '🎧 DJ']) assert.doesNotThrow(() => encodeURIComponent(getInitials(name))); // throws on a lone surrogate
  });

  it('formatTime matches shared (en-US) for valid and invalid times', () => {
    for (const t of ['00:00', '00:30', '09:05', '12:00', '12:59', '13:30', '23:59', '9:05', '', undefined, 'abc', '12', '12:xx', 'xx:30', '25:00', '12:75']) {
      assert.equal(formatTime(t), sharedFormatTime(t, 'en-US'), `formatTime(${String(t)})`);
    }
  });

  it('timeToMinutes matches shared', () => {
    for (const t of ['00:00', '09:05', '23:59', '12', '', undefined, 'abc', '12:xx', '1:2']) {
      assert.equal(timeToMinutes(t), sharedTimeToMinutes(t), `timeToMinutes(${String(t)})`);
    }
  });

  it('formatMoney matches shared formatCents', () => {
    for (const cents of [0, 1, 99, 1240, 100000, 123456789, 5]) {
      for (const cur of ['USD', 'EUR', 'GBP']) {
        assert.equal(formatMoney(cents, cur).replace(/\s/g, ' '), formatCents(cents, cur).replace(/\s/g, ' '), `formatMoney(${cents}, ${cur})`);
      }
    }
  });
});
