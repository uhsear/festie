import 'dotenv/config';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bootServer } from './_boot-server';
import { TEST_DATABASE_URL, skip } from './_test-schema';

describe('bootServer', { skip }, () => {
  test('ignores an email provider key in the environment, so no suite sends real email', async () => {
    const saved = process.env.RESEND_API_KEY;
    process.env.RESEND_API_KEY = 'rk_ambient_should_not_be_used';
    try {
      const server = await bootServer(TEST_DATABASE_URL!);
      try {
        assert.equal(server.planner.config.RESEND_API_KEY, '');
      } finally {
        await server.close();
      }
    } finally {
      if (saved === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = saved;
    }
  });
});
