import { describe, it, expect } from 'vitest';
import { inputBase, inputCompact, sectionHeading } from './styles';

describe('sectionHeading', () => {
  it('starts at the card edge: no horizontal inset, so eyebrows and cards share one left edge', () => {
    expect(sectionHeading).not.toMatch(/\bpx-\d/);
    expect(sectionHeading).toBe('text-sm font-semibold text-text-secondary');
  });
});

describe('fields', () => {
  it('draw focus as one line in the place of the border, on the 12px corner', () => {
    for (const cls of [inputBase, inputCompact]) {
      expect(cls).toContain('focus-visible:outline-2 focus-visible:-outline-offset-1');
      expect(cls.split(' ')).toContain('rounded');
      // Without the space between them, the browser gets neither the transition nor its duration.
      expect(cls.split(' ')).toEqual(expect.arrayContaining(['transition-[border-color,background-color,color]', 'duration-(--duration-med)']));
    }
    expect(inputCompact).toContain('md:text-sm');
  });
});
