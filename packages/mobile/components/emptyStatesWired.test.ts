import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { read } from '../__tests__/read-source';

describe('empty states are wired to EmptyState with an illustration', () => {
  it.each([
    ['components/crew/CrewNoCrewView.tsx', 'ghostRow="crew"', 'title="No crew yet"'],
    ['app/(tabs)/picks.tsx', 'illustration="emptyList"', 'title="You had no picks here"'],
    ['components/CrewExpenses.tsx', 'illustration="emptyList"', 'title="No expenses yet"'],
    ['components/CrewPolls.tsx', 'illustration="emptyList"', 'title="No polls yet"'],
    ['app/inbox.tsx', 'ghostRow="inbox"', 'title={INBOX_COPY.emptyTitle}'],
    ['app/+not-found.tsx', 'illustration="notFound"', 'title={COPY.notFound.title}'],
    ['components/LoadErrorState.tsx', "(offline ? 'offline' : 'loadError')", '<EmptyState'],
  ])('%s', (file, illustration, title) => {
    const src = read(file);
    expect(src).toContain('<EmptyState');
    expect(src).toContain(illustration);
    expect(src).toContain(title);
  });

  it('the empty Picks tab draws no example row and names the Pick button', () => {
    const src = read('app/(tabs)/picks.tsx');
    expect(src).toContain('title="No picks yet"');
    expect(src).toContain('message="Tap Pick on any act and it shows up here."');
    expect(src).not.toContain('ghostRow');
  });

  it('the joining state shows the offline art through LoadErrorState', () => {
    const src = read('components/crew/CrewJoiningState.tsx');
    expect(src).toContain('<LoadErrorState');
    expect(src).toContain('illustration="offline"');
  });

  it.each([
    'components/picks/PicksNoFestivalState.tsx',
    'app/wrap.tsx',
    'app/caught.tsx',
    'app/rate.tsx',
    'app/festival-mode.tsx',
    'app/grid.tsx',
    'app/(tabs)/map.tsx',
  ])('%s offers the shared Choose a festival action', (file) => {
    const src = read(file);
    expect(src).toContain('COPY.festivalLoad.noneCta');
    expect(src).toContain('router.navigate(SCHEDULE_HREF)');
    expect(src).not.toMatch(/message="[^"]*Lineup tab/);
  });

  it('inbox load failure goes through LoadErrorState', () => {
    expect(read('app/inbox.tsx')).toContain('<LoadErrorState');
  });

  it('the error boundary shows the brand mark and the not-found screen uses the shared Button via EmptyState', () => {
    expect(read('components/ErrorBoundary.tsx')).toContain('<BrandMark />');
    expect(read('app/+not-found.tsx')).toContain("action={{ label: COPY.notFound.cta");
  });
});

describe('trail illustrations', () => {
  it('EmptyState draws a fallback icon for every trail illustration', () => {
    const src = read('components/EmptyState.tsx');
    for (const name of ['offline', 'loadError', 'notFound']) {
      expect(src).toContain(`  ${name}:`);
    }
  });
});

describe('ghost rows', () => {
  it('draw their text from the shared row model, with no hard-coded labels', () => {
    const src = read('components/GhostRow.tsx');
    expect(src).toContain("from '@festie/shared/constants/ghostRows'");
    for (const field of ['row.title', 'row.detail', 'row.tokens.border']) expect(src).toContain(field);
    expect(src).not.toContain('pill');
    expect(read('components/EmptyState.tsx')).toMatch(/ghostRow \? \(\s*<GhostRow kind=\{ghostRow\} \/>/);
  });
});

describe('load errors have one source', () => {
  const root = join(__dirname, '..');
  const sources = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return sources(full);
      return /\.tsx$/.test(name) && !/\.test\./.test(name) ? [full] : [];
    });

  it('no screen passes the offline icon to EmptyState; LoadErrorState owns it', () => {
    const offenders = ['app', 'components']
      .flatMap((d) => sources(join(root, d)))
      .filter((f) => /<EmptyState[^>]*icon="cloud-offline-outline"/s.test(readFileSync(f, 'utf8')))
      .map((f) => f.slice(root.length + 1));
    expect(offenders).toEqual([]);
  });

  it('the account history error block renders through LoadErrorState, not an inline offline icon', () => {
    const src = readFileSync(join(root, 'components/AccountHistorySection.tsx'), 'utf8');
    expect(src).toContain('<LoadErrorState');
    expect(src).not.toContain('cloud-offline-outline');
  });
});
