import { describe, it, expect } from 'vitest';
import { FESTIE_ICONS } from '@festie/shared/brand/icons';
import { CONCEPT_IONICON } from './conceptIcons';

describe('CONCEPT_IONICON', () => {
  const names = Object.values(CONCEPT_IONICON);
  it('gives all eight concepts a sign: seven Ionicons and the drawn meeting flag', () => {
    expect(names).toHaveLength(7);
    for (const n of names) expect(n).toBeTruthy();
    expect(CONCEPT_IONICON).not.toHaveProperty('meetUp');
    expect(FESTIE_ICONS.meet.line.length).toBeGreaterThan(0);
  });
  it('keeps star and sparkles out', () => {
    expect(names).not.toContain('star');
    expect(names).not.toContain('sparkles');
  });
  it('gives every concept its own icon', () => {
    expect(new Set(names).size).toBe(names.length);
  });
});
