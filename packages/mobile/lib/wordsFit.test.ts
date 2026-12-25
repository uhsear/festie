import { expect, it } from 'vitest';
import { wordsFit } from './wordsFit';

it.each([
  ['fits with 8 dp for each word', 176, 2, 192, true],
  ['does not fit with 1 dp less', 176, 2, 191, false],
  ['says nothing before the words are measured', 0, 2, 192, true],
  ['says nothing before the track is measured', 176, 2, 0, true],
])('%s', (_name, words, count, room, fits) => {
  expect(wordsFit(words, count, room)).toBe(fits);
});
