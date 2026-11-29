import { describe, expect, it } from 'vitest';
import { GUEST_PROMPT_COPY } from './config';

describe('GUEST_PROMPT_COPY.guestPicks.title', () => {
  const { title } = GUEST_PROMPT_COPY.guestPicks;
  it('keeps the plain text for 0 picks', () => {
    expect(title(0)).toBe('Your picks are saved on this device');
  });
  it('says pick for 1', () => {
    expect(title(1)).toBe('Your 1 pick is saved on this device only');
  });
  it('says picks for n', () => {
    expect(title(5)).toBe('Your 5 picks are saved on this device only');
  });
});
