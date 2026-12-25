import { describe, expect, it } from 'vitest';
import { clashWords, SET_STATUS_WORD } from './facts';
import { getSetStatus } from './setStatus';
import { makeFestivalSet } from '../test-fixtures/festivalSet';

describe('SET_STATUS_WORD', () => {
  const set = makeFestivalSet({ date: '2026-06-10', startTime: '20:00', endTime: '21:00' });
  const kindAt = (now: string) => SET_STATUS_WORD[getSetStatus(set, new Date(now), [], 'UTC').status];

  it('turns amber 30 minutes before the start, not 31', () => {
    expect(kindAt('2026-06-10T19:30:00Z')).toBe('soon');
    expect(kindAt('2026-06-10T19:29:00Z')).toBe('later');
  });

  it('is live while the set plays and over when it ends', () => {
    expect(kindAt('2026-06-10T20:00:00Z')).toBe('live');
    expect(kindAt('2026-06-10T21:01:00Z')).toBe('over');
  });
});

describe('clashWords', () => {
  it('says how long and with whom', () => {
    expect(clashWords(30, 'Gamma')).toBe('30 min clash with Gamma');
    expect(clashWords(80, 'Gamma')).toBe('1 h 20 min clash with Gamma');
    expect(clashWords(30)).toBe('30 min clash');
  });

  it('names no length without a full minute', () => {
    expect(clashWords(0, 'Gamma')).toBe('Clash with Gamma');
    expect(clashWords()).toBe('Clash');
  });
});
