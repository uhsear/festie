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
    ['routes/inbox.tsx', 'ghostRow="inbox"'],
    ['routes/crew.tsx', 'ghostRow="crew"'],
    ['routes/not-found.tsx', 'illustration="notFound"'],
    ['routes/plan-snapshot.tsx', 'illustration="emptyList"'],
  ])('%s has %s', (file, illustration) => {
    const text = read(file);
    expect(text).toContain('<EmptyState');
    expect(text).toContain(illustration);
  });

  it('the empty Picks page draws no example row', () => {
    expect(read('routes/picks.tsx')).not.toContain('ghostRow');
  });

  it('every error boundary renders through ErrorState', () => {
    expect(read('components/layout/RouteErrorBoundary.tsx')).toContain('<ErrorState');
    expect(read('components/layout/GlobalErrorBoundary.tsx')).toContain('<ErrorState');
  });

  it('EmptyState draws a fallback icon for every trail illustration', () => {
    const text = read('components/ui/EmptyState.tsx');
    for (const name of ['offline', 'loadError', 'notFound']) {
      expect(text).toContain(`  ${name}:`);
    }
  });
});
