import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Source-level guards: mobile tests run in plain node with no RN render harness.
const read = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

describe('Now & Next crew line', () => {
  const surface = read('components/NowSurface.tsx');
  const screen = read('app/festival-mode.tsx');

  it('feeds the hero and Up next from the shared hook', () => {
    expect(screen).toContain('useCrewPickLine()');
    expect(screen.match(/getCrewLine=\{getCrewLine\}/g)).toHaveLength(2);
  });

  it('puts the line in the row accessible name, on every row type', () => {
    expect(surface.match(/\$\{crewLine \? ` \$\{crewLine\}\.` : ''\} Open details/g)).toHaveLength(3);
  });

  it('says Coming up over the next set, not Now', () => {
    const next = surface.slice(surface.indexOf('const startsIn = fmtStartsIn(next.start'));
    expect(next.slice(0, next.indexOf('body = ('))).toContain('heading = COPY.nowNext.comingUp;');
  });

  it('lets the line wrap so it fits the smallest screen, and builds no names itself', () => {
    expect(surface).not.toMatch(/fm-crew-line[^\n]*numberOfLines/);
    expect(surface).not.toContain('Crew member');
  });
});
