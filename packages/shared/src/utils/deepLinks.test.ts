import { describe, it, expect } from 'vitest';
import { rewriteWebPathForApp, scheduleViewForLink, findFestivalBySlug } from './deepLinks';

describe('rewriteWebPathForApp', () => {
  it.each([
    ['https://festie.us/s/abc_123-X', '/friend-picks?from=abc_123-X'],
    ['https://festie.us/s/abc/', '/friend-picks?from=abc'],
    ['https://festie.us/s/u/Jane', '/friend-picks?from=u%2Fjane'],
    ['festie://s/u/jane', '/friend-picks?from=u%2Fjane'],
    ['https://festie.us/s/u/Jane%20Doe', '/friend-picks?from=u%2Fjane%20doe'],
    ['https://festie.us/compare', '/crew-compare'],
    ['https://festie.us/compare?x=1', '/crew-compare?x=1'],
  ])('rewrites %s', (input, expected) => {
    expect(rewriteWebPathForApp(input)).toBe(expected);
  });

  it.each([
    'https://festie.us/join/ABC',
    'https://festie.us/wrap',
    'https://festie.us/rate',
    'https://festie.us/verify-email?token=abc',
    'https://festie.us/set/1',
    'https://festie.us/f/edc',
    'https://festie.us/f/edc?view=lineup',
    'festie://f/edc',
    'https://festie.us/discord/link',
    'festie://discord/link',
    'https://festie.us/s/abc/json',
    'https://festie.us/s/bad%20token',
    'https://festie.us/s/%E0%A4%A',
    'https://evil.example/s/abc',
    'festie://friend-picks?from=abc',
  ])('leaves %s alone', (input) => {
    expect(rewriteWebPathForApp(input)).toBeNull();
  });

  it('rejects an oversized link', () => {
    expect(rewriteWebPathForApp(`https://festie.us/s/${'a'.repeat(3000)}`)).toBeNull();
  });
});

describe('scheduleViewForLink', () => {
  it('maps lineup to cards and times to timeline', () => {
    expect(scheduleViewForLink('lineup')).toBe('cards');
    expect(scheduleViewForLink('times')).toBe('timeline');
  });
  it.each([undefined, '', 'constructor', '__proto__', 'toString', 'LINEUP', 'cards'])('ignores %s', (view) => {
    expect(scheduleViewForLink(view)).toBeUndefined();
  });
});

describe('findFestivalBySlug', () => {
  const live = [{ id: 'a', slug: 'one' }];
  const past = [{ id: 'b', slug: 'two' }, { id: 'c', slug: 'one' }];
  it('searches the lists in order', () => {
    expect(findFestivalBySlug([live, past], 'one')?.id).toBe('a');
    expect(findFestivalBySlug([live, past], 'two')?.id).toBe('b');
  });
  it('returns undefined for a missing or empty slug', () => {
    expect(findFestivalBySlug([live, past], 'nope')).toBeUndefined();
    expect(findFestivalBySlug([[{ id: 'x', slug: '' }]], '')).toBeUndefined();
  });
});
