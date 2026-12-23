import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Source-level guards: mobile tests run in plain node with no RN render harness.
const read = (f: string) => readFileSync(join(__dirname, f), 'utf8');

describe('CrewStatus with no statuses', () => {
  const src = read('CrewStatus.tsx');

  it('shows one line, without avatars, a member count or the staleness note', () => {
    expect(src).toContain('<Text style={styles.emptyText}>No one has shared a status yet</Text>');
    expect(src).not.toContain('Avatar');
    expect(src).toContain('{activeStatuses.length > 0 ? <Text style={styles.banner}>{CREW_STATUS_HONESTY}</Text> : null}');
  });

  it('renders nothing on an archived festival', () => {
    expect(src).toContain('if (readOnly && activeStatuses.length === 0) return null;');
  });
});

describe('NowSurface untimed start', () => {
  it('uses the weekday, not an invented clock time, when startsAtTimed is false', () => {
    // The weekday-only rule lives in the shared festivalStartCopy (covered by its own tests); the screen must use it.
    expect(read('NowSurface.tsx')).toContain('festivalStartCopy(startsAt, startsAtTimed, nowMs, timeZone)');
  });
});

describe('CrewPolls festival scoping (C12)', () => {
  it('derives the lineup and festivalId from festivalForCrew, not currentFestival directly', () => {
    const src = read('CrewPolls.tsx');
    expect(src).toContain('festivalForCrew(activeCrew, currentFestival)');
    expect(src).toContain('const festivalId = crewFestival?.id ?? null;');
  });
});
