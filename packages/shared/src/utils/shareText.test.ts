import { describe, it, expect } from 'vitest';
import { crewWrapShareText, gridShareText, nativeSharePayload, withLink, wrapCardShareText } from './shareText';

describe('gridShareText', () => {
  it('pluralises and names the picks', () => {
    expect(gridShareText('Fest', 12, 1)).toBe('My Fest picks 🎪\n12 picks · 1 stage');
    expect(gridShareText('Fest', 1, 3)).toBe('My Fest picks 🎪\n1 pick · 3 stages');
  });
  it('skips the pick count when there are no picks', () => {
    expect(gridShareText('Fest', 0, 2)).toBe('My Fest picks 🎪\n2 stages');
  });
});

describe('wrapCardShareText', () => {
  it('sentence-cases an all-caps kicker', () => {
    const text = wrapCardShareText(
      { kicker: 'YOUR PLAN', headline: '3 sets planned', sub: '1 must-see · 1 day · 1 stage' },
      'Test Fest',
    );
    expect(text).toBe('My Test Fest Festival Wrap\nYour plan: 3 sets planned\n1 must-see · 1 day · 1 stage');
  });
  it('keeps a mixed-case kicker and skips a missing sub', () => {
    expect(wrapCardShareText({ kicker: 'With DJ Snake', headline: 'h' }, 'F')).toBe('My F Festival Wrap\nWith DJ Snake: h');
  });
});

describe('crewWrapShareText', () => {
  it('names the Crew Wrap', () => {
    expect(crewWrapShareText('Fest', 'The Crew', 4)).toBe('Our Fest Crew Wrap\nThe Crew · 4 in the crew');
  });
});

describe('withLink', () => {
  it('puts the link on the last line', () => {
    expect(withLink('hi', 'https://x')).toBe('hi\nhttps://x');
  });
});

describe('nativeSharePayload', () => {
  it('sends the url as its own item on iOS and in the message on Android', () => {
    expect(nativeSharePayload('Hi', 'https://x.test', true)).toEqual({ message: 'Hi', url: 'https://x.test' });
    expect(nativeSharePayload('Hi', 'https://x.test', false)).toEqual({ message: 'Hi\nhttps://x.test' });
  });
});
