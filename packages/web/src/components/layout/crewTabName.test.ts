import { describe, it, expect } from 'vitest';
import { crewTabName } from './crewTabName';

describe('crewTabName', () => {
  it('starts with the visible label and carries the visible badge text', () => {
    expect(crewTabName('Crew', null)).toBe('Crew');
    expect(crewTabName('Crew', '3')).toBe('Crew, 3 new');
    expect(crewTabName('Crew', '9+')).toBe('Crew, 9+ new');
    expect(crewTabName('Crew', '')).toBe('Crew, needs attention');
  });
});
