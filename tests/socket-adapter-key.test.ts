import assert from 'node:assert/strict';
import { test } from 'node:test';

import { socketAdapterKey } from '../lib/socket-setup.js';

test('socketAdapterKey keeps the legacy key for db 0 or unset', () => {
  assert.equal(socketAdapterKey(undefined), 'fp-sio');
  assert.equal(socketAdapterKey(0), 'fp-sio');
});

test('socketAdapterKey separates non-zero dbs', () => {
  assert.equal(socketAdapterKey(1), 'fp-sio-db1');
});
