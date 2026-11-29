import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('guest picks banner count', () => {
  it('the picks tab passes the list count, not the raw pick map', () => {
    const src = read('app/(tabs)/picks.tsx');
    expect(src).toContain('pickCount={stats.total}');
    expect(src).not.toContain('Object.keys(picks');
  });

  it('the header hands the count to the banner', () => {
    expect(read('components/picks/PicksHeader.tsx')).toContain('<GuestPicksBanner pickCount={pickCount} />');
  });

  it('the banner renders the count title', () => {
    expect(read('components/GuestPicksBanner.tsx')).toContain('title(pickCount)');
  });
});
