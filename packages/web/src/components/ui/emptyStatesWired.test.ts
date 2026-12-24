import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = join(__dirname, '..', '..');
const read = (rel: string) => readFileSync(join(src, rel), 'utf8');

describe('empty and error states are wired to EmptyState with an illustration', () => {
  it.each([
    ['components/features/FestivalLoadError.tsx', 'illustration="loadError"'],
    ['routes/inbox.tsx', 'illustration="loadError"'],
    ['routes/crew.tsx', 'illustration="offline"'],
    ['routes/crew.tsx', "illustration={offlineMode ? 'offline' : 'loadError'}"],
    ['routes/inbox.tsx', 'illustration="alerts"'],
    ['routes/crew.tsx', 'illustration="crew"'],
    ['routes/not-found.tsx', 'illustration="notFound"'],
    ['routes/plan-snapshot.tsx', 'illustration="notFound"'],
  ])('%s has %s', (file, illustration) => {
    const text = read(file);
    expect(text).toContain('<EmptyState');
    expect(text).toContain(illustration);
  });

  it.each([
    ['routes/cards.tsx', "illustration: 'lineup'"],
    ['routes/grid.tsx', "illustration: 'lineup'"],
    ['routes/rate.tsx', '<Picture name="done" />'],
    ['routes/rate.tsx', 'illustration="notFound"'],
    ['routes/caught.tsx', 'illustration="notFound"'],
  ])('%s draws %s', (file, picture) => {
    expect(read(file)).toContain(picture);
  });

  it('the empty Picks page draws no example row', () => {
    expect(read('routes/picks.tsx')).not.toMatch(/ghost-?row/i);
  });

  it('every error boundary renders through ErrorState', () => {
    expect(read('components/layout/RouteErrorBoundary.tsx')).toContain('<ErrorState');
    expect(read('components/layout/GlobalErrorBoundary.tsx')).toContain('<ErrorState');
  });

  it.each([
    ['routes/caught.tsx', 1, 0],
    ['routes/compare.tsx', 2, 1],
    ['routes/crew-plan.tsx', 1, 1],
    ['routes/rate.tsx', 1, 0],
    ['routes/wrap.tsx', 2, 0],
  ])('%s passes the state, not an icon, for each failed load and each wait for the network', (file, loadErrors, offline) => {
    const states = read(file).match(/<EmptyState[\s\S]*?\btitle=/g) ?? [];
    expect(states.filter((s) => s.includes('illustration="loadError"'))).toHaveLength(loadErrors);
    expect(states.filter((s) => s.includes('illustration="offline"'))).toHaveLength(offline);
    expect(states.filter((s) => s.includes('illustration=') && s.includes('icon='))).toEqual([]);
  });

  it.each(['ExpensesTab', 'MeetingPointsTab', 'PackingTab', 'PollsTab', 'RidesTab'])('%s keeps every state compact, so a tab never stacks pictures', (tab) => {
    const states = read(`components/crew/${tab}.tsx`).match(/<EmptyState[\s\S]*?\btitle=/g) ?? [];
    const drawn = states.filter((s) => s.includes('illustration='));
    expect(drawn.length).toBeGreaterThan(0);
    for (const s of drawn) expect(s).toMatch(/\bcompact\b/);
  });
});
