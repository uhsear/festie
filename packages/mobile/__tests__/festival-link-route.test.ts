import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('app/f/[slug] festival link route', () => {
  const src = read('app/f/[slug].tsx');

  it('maps view=lineup to cards and view=times to timeline, and never forwards the raw view', () => {
    expect(src).toContain("{ lineup: 'cards', times: 'timeline' }");
    expect(src).toContain('params: { scheduleView }');
    expect(src).not.toMatch(/params:\s*\{[^}]*\bview\b/);
  });
  it('looks in the loaded festivals, then loadFestivals, then loadArchivedFestivals', () => {
    const a = src.indexOf('findBySlug(slug)');
    const b = src.indexOf('loadFestivals()');
    const c = src.indexOf('loadArchivedFestivals()');
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
  });
  it('wraps selectFestival in try/catch with a toast and offers Open on web', () => {
    expect(src).toMatch(/try \{\s*await useFestivalDataStore\.getState\(\)\.selectFestival\(found\.id\);\s*\} catch \(err\) \{\s*useUIStore\.getState\(\)\.showToast/);
    expect(src).toContain('Festival not found');
    expect(src).toContain('Open on web');
  });
});
