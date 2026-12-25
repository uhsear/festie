import { describe, expect, it } from 'vitest';
import { baselineEm, em, spaced, wrap, wrapName, type PosterFace } from './posterType';

const CLASH: PosterFace[] = ['title', 'must', 'want', 'maybe'];
const GROTESK: PosterFace[] = ['time', 'strong', 'detail', 'soft'];

describe('poster type', () => {
  it('places the baseline from the ascent and the descent of each font, in a line of 1.3 em', () => {
    // (1.3 - 0.89 - 0.25) / 2 + 0.89 and (1.3 - 0.984 - 0.292) / 2 + 0.984
    for (const face of CLASH) expect(baselineEm(face), face).toBeCloseTo(0.97, 9);
    for (const face of GROTESK) expect(baselineEm(face), face).toBeCloseTo(0.996, 9);
  });

  it('sets the words of a Clash name two spaces apart, and leaves the other font alone', () => {
    for (const face of CLASH) expect(spaced(' Dom  Dolla Live ', face), face).toBe('Dom  Dolla  Live');
    for (const face of GROTESK) expect(spaced('Kinetic Field', face), face).toBe('Kinetic Field');
    // The width counts both spaces: 0.14 em each in the heaviest weight.
    expect(em('A A', 'must') - 2 * em('A', 'must')).toBeCloseTo(0.28 * 1.015, 6);
  });

  it('counts emoji and signs of other scripts at least as wide as a fallback font draws them', () => {
    // Widths that Chromium measured, in em.
    for (const [sign, drawn] of [['🔥', 1.373], ['⚡', 1.373], ['日', 1], ['한', 1], ['Щ', 1.019], ['ش', 0.899]] as const) {
      expect(em(sign, 'must') + 1e-3, sign).toBeGreaterThanOrEqual(drawn - 0.004);
    }
  });

  it('wraps between words, and a B2B between its artists', () => {
    expect(wrap('Alison Wonderland', 5, 'must', 1)).toEqual(['Alison', 'Wonderland']);
    const width = 5 * em('B2B John Summit', 'want') + 0.01;
    expect(wrapName('Dom Dolla B2B John Summit', 5, 'want', width, 'B2B')).toEqual(['Dom Dolla', 'B2B John Summit']);
  });

  it.each([
    ['the separator of the festival, taken as plain text', 'Kaskade (+) John Summit', '(+)', ['Kaskade', '(+) John Summit']],
    ['"vs"', 'Subtronics vs John Summit', 'B2B', ['Subtronics', 'vs John Summit']],
    ['"VS."', 'Subtronics VS. John Summit', 'B2B', ['Subtronics', 'VS. John Summit']],
    ['"B2B", also when the festival writes something else', 'Dom Dolla B2B John Summit', '(+)', ['Dom Dolla', 'B2B John Summit']],
    ['"& The"', 'Sam Feldt & The Heartfeldt', 'B2B', ['Sam Feldt', '& The Heartfeldt']],
  ])('breaks a name before %s, never inside an artist', (_, name, separator, lines) => {
    // One line holds the last act, and also the first act with the word that joins the two.
    const joined = `${lines[0]} ${lines[1]!.split(' ')[0]}`;
    const width = 5 * Math.max(em(lines[1]!, 'want'), em(joined, 'want')) + 0.01;
    expect(wrap(name, 5, 'want', width)[0]).toContain(joined);
    expect(wrapName(name, 5, 'want', width, separator)).toEqual(lines);
  });
});
