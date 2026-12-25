import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { read } from '../__tests__/read-source';

describe('empty states are wired to EmptyState with an illustration', () => {
  it.each([
    ['components/crew/CrewNoCrewView.tsx', 'illustration="crew"', 'title="No crew yet"'],
    ['app/(tabs)/picks.tsx', 'illustration="picks"', 'title="You had no picks here"'],
    ['app/inbox.tsx', 'illustration="alerts"', 'title={INBOX_COPY.emptyTitle}'],
    ['app/+not-found.tsx', 'illustration="notFound"', 'title={COPY.notFound.title}'],
    ['components/LoadErrorState.tsx', "(offline ? 'offline' : 'loadError')", '<EmptyState'],
  ])('%s', (file, illustration, title) => {
    const src = read(file);
    expect(src).toContain('<EmptyState');
    expect(src).toContain(illustration);
    expect(src).toContain(title);
  });

  it.each([
    ['CrewExpenses', '>No expenses yet.</Text>'],
    ['CrewPolls', '>No polls yet.</Text>'],
    ['CrewRides', '>No rides yet.</Text>'],
    ['CrewMeetingPoints', '>No meeting points yet.</Text>'],
    ['CrewPacking', '>Start from a list:</Text>'],
  ])('an empty %s section says one line, with no picture or heading', (name, line) => {
    const src = read(`components/${name}.tsx`);
    expect(src).toContain(line);
    expect(src).not.toContain('EmptyState');
  });

  it.each([
    ['app/(tabs)/index.tsx', 'illustration="lineup"'],
    ['app/(tabs)/index.tsx', "illustration={allSets.length === 0 ? 'lineup' : undefined}"],
    ['app/(tabs)/index.tsx', "illustration={dayTimesPending ? 'lineup' : undefined}"],
    ['app/grid.tsx', 'illustration={empty.illustration}'],
    ['components/OfflineMap.tsx', 'illustration="map"'],
    ['app/rate.tsx', 'illustration="done"'],
    ['app/rate.tsx', 'illustration="notFound"'],
    ['app/caught.tsx', 'illustration="notFound"'],
    ['app/friend-picks.tsx', 'illustration="notFound"'],
    ['app/set/[setId].tsx', 'illustration="notFound"'],
  ])('%s draws %s', (file, picture) => {
    expect(read(file)).toContain(picture);
  });

  it('the empty Picks tab draws no example row and names the Pick button', () => {
    const src = read('app/(tabs)/picks.tsx');
    expect(src).toContain('title="No picks yet"');
    expect(src).toContain('message="Tap Pick on any act and it shows up here."');
    expect(src).not.toMatch(/ghost-?row/i);
  });

  const inScreen = /status === 'error' \|\| status === 'joining'\) \{\s+return[^;]*<CrewStatusBody status=\{status\}/;
  it.each([
    ['components/crew/CrewJoiningState.tsx', /<CrewStatusBody status="joining"/],
    ['app/crew-plan.tsx', inScreen],
    ['app/crew-compare.tsx', inScreen],
    ['app/meeting-point-new.tsx', inScreen],
  ])('the joining state in %s shows the offline art through LoadErrorState', (file, body) => {
    expect(read(file)).toMatch(body);
    expect(read('components/crew/CrewStatusBody.tsx')).toMatch(/<LoadErrorState\s+illustration="offline"\s+title="Joining when you're back online"/);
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

  it('the error boundary shows words only and the not-found screen uses the shared Button via EmptyState', () => {
    expect(read('components/ErrorBoundary.tsx')).not.toMatch(/BrandMark|<Picture|<Svg/);
    expect(read('app/+not-found.tsx')).toContain("action={{ label: COPY.notFound.cta");
  });
});

describe('pictures', () => {
  it('EmptyState draws the shared picture unless the section is compact, and still announces the state', () => {
    const src = read('components/EmptyState.tsx');
    expect(src).toContain("const picture = illustration && illustration !== 'emptyList' && !compact ? pictureFor(illustration) : null;");
    expect(src).toContain('<Picture name={picture} size={smallPicture ? pictureSlotSmall : undefined} />');
    expect(src).toContain("const announces = illustration === 'loadError' || illustration === 'offline';");
  });

  it('Picture takes the small slot at large text and in a low window, and stays hidden from screen readers', () => {
    const src = read('components/Picture.tsx');
    expect(src).toContain('largeText || lowWindow ? pictureSlotSmall : pictureSlot');
    expect(src).toContain('height < PICTURE_LOW_WINDOW');
    expect(src).toContain('accessibilityElementsHidden importantForAccessibility="no-hide-descendants"');
  });

  it('a failed crew section shows words and a button, with no picture', () => {
    expect(read('components/CrewSectionPlaceholder.tsx')).toMatch(/<LoadErrorState\s+compact\b/);
  });

  it.each([
    ['app/manage/artists.tsx', 'title={COPY.searchError.title}'],
    ['app/manage/artists.tsx', 'title={COPY.suggestionsError.title}'],
    ['app/caught.tsx', 'title="Couldn\'t load the lineup."'],
  ])('the failed section in %s with %s has no picture', (file, title) => {
    const states = read(file).match(/<LoadErrorState[\s\S]*?\/>/g) ?? [];
    const section = states.filter((s) => s.includes(title));
    expect(section).toHaveLength(1);
    expect(section[0]).toMatch(/<LoadErrorState\s+compact\b/);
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
