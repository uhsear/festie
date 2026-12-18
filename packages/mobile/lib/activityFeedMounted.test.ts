import { describe, expect, it } from 'vitest';
import { isActivityFeedMounted, markActivityFeedMounted } from './activityFeedMounted';

describe('activityFeedMounted', () => {
  it('is closed until a feed registers and closed again after cleanup', () => {
    expect(isActivityFeedMounted()).toBe(false);
    const close = markActivityFeedMounted();
    expect(isActivityFeedMounted()).toBe(true);
    close();
    expect(isActivityFeedMounted()).toBe(false);
  });

  it('stays open while an overlapping feed is open and ignores a repeated cleanup', () => {
    const a = markActivityFeedMounted();
    const b = markActivityFeedMounted();
    a();
    a();
    expect(isActivityFeedMounted()).toBe(true);
    b();
    expect(isActivityFeedMounted()).toBe(false);
  });
});
