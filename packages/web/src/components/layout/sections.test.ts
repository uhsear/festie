import { describe, it, expect } from 'vitest';
import { activeSection } from './sections';

describe('activeSection', () => {
  it('maps schedule views to lineup', () => {
    expect(activeSection('/')).toBe('lineup');
    expect(activeSection('/grid')).toBe('lineup');
  });
  it('keeps crew active on crew-plan and compare', () => {
    expect(activeSection('/crew-plan')).toBe('crew');
    expect(activeSection('/compare')).toBe('crew');
  });
  it('maps wrap to more and /map to map', () => {
    expect(activeSection('/wrap')).toBe('more');
    expect(activeSection('/map')).toBe('map');
  });
  it('maps secondary routes to their section', () => {
    expect(activeSection('/festival-mode')).toBe('lineup');
    expect(activeSection('/set/abc')).toBe('lineup');
    expect(activeSection('/friend-picks')).toBe('myPlan');
    for (const p of ['/inbox', '/rate', '/caught', '/manage']) expect(activeSection(p)).toBe('more');
  });
  it('returns null for unrelated paths', () => {
    expect(activeSection('/login')).toBeNull();
  });
});
