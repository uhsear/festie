import { describe, expect, it } from 'vitest';
import { guideHref, nearType, readGuideStart } from './guideRoute';

describe('the way into the guide', () => {
  it.each(['mp:m1', 'peer:u2', 'sos:u3', 'stage:main', 'amenity:a:b', 'zone:z 1', 'near:water'])('%s goes there and back', (key) => {
    const { pathname, params } = guideHref(key);
    expect(pathname).toBe('/compass');
    expect(readGuideStart(params)).toEqual({ key });
  });

  it('names the type of a nearest place, and of no other key', () => {
    expect(nearType('near:water')).toBe('water');
    expect(nearType('amenity:near:water')).toBeNull();
  });

  it.each<[string, Record<string, string | string[]>, unknown]>([
    ['a meeting point', { mpId: 'm1' }, { key: 'mp:m1' }],
    ['a friend', { peer: 'u2' }, { key: 'peer:u2' }],
    ['a friend before a meeting point', { peer: 'u2', mpId: 'm1' }, { key: 'peer:u2' }],
    ['a point', { label: 'Mesa', latitude: '35.5', longitude: '-86.25' }, { name: 'Mesa', coord: { latitude: 35.5, longitude: -86.25 } }],
    ['a point without a name', { latitude: '0', longitude: '0' }, { name: 'Meeting point', coord: { latitude: 0, longitude: 0 } }],
    ['the first of a repeated value', { mpId: ['m1', 'm2'] }, { key: 'mp:m1' }],
  ])('still opens an old link to %s', (_name, params, start) => {
    expect(readGuideStart(params)).toEqual(start);
  });

  it.each<[string, Record<string, string>]>([
    ['nothing', {}],
    ['an empty key', { to: '' }],
    ['a kind without an id', { to: 'stage:' }],
    ['an unknown kind', { to: 'bar:1' }],
    ['a key inside other text', { to: 'x stage:1' }],
    ['half a point', { latitude: '35.5' }],
    ['a point off the globe', { latitude: '95', longitude: '10' }],
    ['a point that is text', { latitude: 'north', longitude: '10' }],
    ['an empty point', { latitude: '', longitude: '' }],
  ])('opens "Where to?" for %s', (_name, params) => {
    expect(readGuideStart(params)).toBeNull();
  });
});
