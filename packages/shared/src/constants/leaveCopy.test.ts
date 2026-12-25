import { describe, expect, it } from 'vitest';
import { LEAVE_COPY } from './leaveCopy';

describe('LEAVE_COPY.body', () => {
  it.each([
    [{ count: 2, name: 'Demo Fest 2027' }, '2 changes in Demo Fest 2027 are not saved.'],
    [{ count: 1, name: 'Demo Fest 2027' }, '1 change in Demo Fest 2027 is not saved.'],
    [{ count: 3 }, '3 changes are not saved.'],
    [{ name: ' Demo Fest 2027 ' }, 'Your changes in Demo Fest 2027 are not saved.'],
    [{ count: 0, name: '  ' }, 'Your changes are not saved.'],
    [undefined, 'Your changes are not saved.'],
  ])('%j', (work, text) => {
    expect(LEAVE_COPY.body(work)).toBe(text);
  });
});
