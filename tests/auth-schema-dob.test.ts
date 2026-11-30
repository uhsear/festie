// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { registerSchema } from '../lib/schemas/auth';

const body = (dateOfBirth: string) => ({
  username: 'qa_dob_user',
  password: 'Sup3rSecret!pass',
  email: 'qa-dob@example.com',
  dateOfBirth,
  tosAccepted: true,
});

describe('registerSchema dateOfBirth calendar validation', () => {
  for (const dob of ['1990-02-31', '1990-04-31', '2007-02-29', '1990-02-30', '1990-13-01']) {
    it(`rejects ${dob} as Invalid date of birth`, () => {
      const r = registerSchema.safeParse(body(dob));
      assert.equal(r.success, false);
      assert.ok(r.error?.issues.some((i) => i.message === 'Invalid date of birth'));
    });
  }

  for (const dob of ['1990-02-28', '2000-02-29']) {
    it(`accepts real date ${dob}`, () => {
      assert.equal(registerSchema.safeParse(body(dob)).success, true);
    });
  }
});
