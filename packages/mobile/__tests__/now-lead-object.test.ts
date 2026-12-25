import type { ReactElement } from 'react';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { read } from './read-source';

const h = vi.hoisted(() => ({ nowMs: 0, selectedDay: 0, announce: vi.fn(), data: {} as Record<string, unknown> }));

// No React renderer in this node harness: every hook is mocked, so the strip is called as a plain function.
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useEffect: (run: () => void) => run(),
  useMemo: (make: () => unknown) => make(),
  useRef: (current: unknown) => ({ current }),
}));
vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: h.announce },
  View: 'View',
  Text: 'Text',
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('@festie/shared/hooks', () => ({ useFestival: () => ({ getStageName: () => 'Main Stage' }) }));
vi.mock('@festie/shared/stores', () => ({
  selectMyPicks: (s: { picks: unknown }) => s.picks,
  useFestivalDataStore: (sel: (s: unknown) => unknown) => sel(h.data),
  useFestivalStore: (sel: (s: unknown) => unknown) => sel({ selectedDay: h.selectedDay }),
}));
vi.mock('../hooks/useTokens', () => ({
  makeStyles: () => () => ({}),
  typeStyle: () => ({}),
  useTokens: () => ({ iconSize: {}, colors: { text: {} } }),
}));
vi.mock('../hooks/useNow', () => ({ useNow: () => h.nowMs }));
vi.mock('../components/LiveDot', () => ({ default: 'LiveDot' }));
vi.mock('../components/AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('../components/ArtistName', () => ({ default: 'ArtistName', artistOpenActions: () => ({}) }));
vi.mock('../components/SetChangeEnter', () => ({ default: 'SetChangeEnter' }));

const { default: NowNextStrip } = await import('../components/NowNextStrip');

/** The strip's spoken label, or null when it draws nothing. */
function stripLabel() {
  const out = NowNextStrip({ onPress: () => {} }) as ReactElement<{
    children: ReactElement<{ accessibilityLabel: string }>;
  }> | null;
  return out && out.props.children.props.accessibilityLabel;
}

// September in New York is UTC-4.
const ny = (day: number, hours: number, minutes = 0) => Date.UTC(2026, 8, day, hours + 4, minutes);

describe('Now & Next strip on a festival night', () => {
  const set = (id: string, dayIndex: number, startTime: string, endTime: string) => ({
    id,
    festivalId: 'f',
    stageId: 's',
    artist: id,
    dayIndex,
    startTime,
    endTime,
  });

  beforeEach(() => {
    h.announce.mockClear();
    h.selectedDay = 0;
    h.data = {
      currentFestival: { timeZone: 'America/New_York' },
      days: [{ date: '2026-09-04' }, { date: '2026-09-05' }],
      sets: [set('Dusk', 0, '20:00', '21:00'), set('Late', 0, '00:10', '01:00'), set('Sunset', 1, '18:00', '19:00')],
      picks: { Dusk: 'must', Late: 'must', Sunset: 'must' },
    };
  });

  it('counts down to a pick after midnight, since it belongs to the same festival night', () => {
    h.nowMs = ny(4, 23, 50);
    expect(stripLabel()).toBe('Up next: Late at Main Stage, in 20 min. Open Now & Next.');
    h.nowMs = ny(4, 22);
    expect(stripLabel()).toContain(', in 2 h 10 min.');
  });

  it('names the day and clock for a pick 12 hours or more away', () => {
    h.nowMs = ny(5, 2);
    expect(stripLabel()).toBe('Up next: Sunset at Main Stage, Sat 6:00 PM. Open Now & Next.');
  });

  it("hides on another day's tab while the festival runs, and still announces the live pick", () => {
    h.nowMs = ny(4, 20, 30);
    expect(stripLabel()).toContain('Now playing: Dusk');
    h.announce.mockClear();
    h.selectedDay = 1;
    expect(stripLabel()).toBeNull();
    expect(h.announce).toHaveBeenCalledWith('Now playing: Dusk at Main Stage');
  });

  it('shows on every tab when today is not a festival day', () => {
    h.nowMs = ny(4, 5);
    h.selectedDay = 1;
    expect(stripLabel()).toContain('Up next: Dusk');
  });
});

describe('Now & Next lead object (DP-37)', () => {
  const src = read('components/NowSurface.tsx');
  it('draws the set name at heading in ink, with the stage colour on a rail, and the next countdown at display-xl, tabular', () => {
    expect(src).toContain("artist: { ...typeStyle('heading'), color: t.colors.text.primary }");
    expect(src).not.toMatch(/s\.artist, stageColor/);
    expect(src).toContain('rail: { position:');
    expect(src).toContain("typeStyle('display-xl', undefined, { tabular: true })");
  });
  it('labels the pre-festival section Coming up and takes its copy from the shared helper', () => {
    expect(src).toContain('COPY.nowNext.comingUp');
    expect(src).toContain('festivalStartCopy(startsAt, startsAtTimed, nowMs, timeZone)');
  });
  it('counts down before the festival and shows a card with the Wrap icon after it, not a thumbnail', () => {
    expect(src).toContain("typeStyle('display-lg', undefined, { tabular: true })");
    expect(src).toContain('icon={CONCEPT_IONICON.wrap}');
    expect(src).not.toMatch(/WrapThumb|wrapThumb|festivalTint/);
  });
  it('gives the Up next icon the top margin of its label, so both centre on one line', () => {
    expect(read('components/SectionLabel.tsx')).toContain('marginTop: t.spacing[3],');
    expect(src).toMatch(/name="play-skip-forward"[^>]*style=\{\{ marginTop: t\.spacing\[3\] \}\}/);
  });
  it('never prints the festival name inside the hero', () => {
    expect(src).not.toContain('festivalName');
  });
  it('drops the Now heading after the festival and makes the wrap title the header', () => {
    expect(src).toMatch(/\{phase === 'after' \? null : \(\s*<View style=\{s\.headingRow\}>/);
    expect(src).toMatch(/<Quiet\s+heading\s+icon=\{CONCEPT_IONICON\.wrap\}\s+title="That's a wrap"/);
    expect(src).toContain("accessibilityRole={heading ? 'header' : undefined}");
  });
  it('fills one button after the festival: Settle up while money is owed, else the Wrap', () => {
    const screen = read('app/festival-mode.tsx');
    // A balance that is still loading or failed is null, and never counts as owed or settled.
    expect(screen).toContain('const moneyOwed = balance !== null && Math.abs(balance) > 0.01;');
    expect(screen.match(/moneyOwed=\{moneyOwed\}/g)).toHaveLength(2);
    expect(screen).toMatch(/balance=\{balance\}\s/);
    expect(src).toContain("<Button label={COPY.wrap.open} variant={moneyOwed ? 'secondary' : 'primary'} onPress={onWrap} />");
    expect(src).toContain('{moneyOwed ? <Button label="Settle up" onPress={onSettle} /> : null}');
    expect(src).toContain('{wrapUpBalanceLine(balance, balanceFailed)}');
  });
});

describe('Now & Next live handoff (DP-50)', () => {
  it('fades the card in at the medium duration, gated by Reduce Motion', () => {
    const src = read('components/SetChangeEnter.tsx');
    expect(src).toContain('FadeIn.duration(motionDuration.med)');
    expect(src).toMatch(/if \(reduceMotion\) return <>\{children\}<\/>/);
  });
  it('keys each card by set id so a set change replays the entrance', () => {
    expect(read('components/NowSurface.tsx')).toContain('<SetChangeEnter key={set.id}>');
    expect(read('components/NowSurface.tsx')).toContain('<SetChangeEnter key={next.set.id}>');
    expect(read('components/NowNextStrip.tsx')).toContain('<SetChangeEnter key={focus.set.id}>');
  });
});

describe('Now & Next strip concurrent live sets', () => {
  const src = read('components/NowNextStrip.tsx');
  it('leads with one set and folds the rest into a count', () => {
    expect(src).toContain('const nowSet = current[0];');
    expect(src).toContain('`+${current.length - 1} more live`');
    expect(src).toContain('testID="now-next-more"');
  });
  it('passes empty picks, not none, so it never reads the whole lineup', () => {
    expect(src).toContain('selectNowNext({ sets, days, picks: picks ?? {}, nowMs, timeZone, upcomingLimit: 1 })');
  });
  it('announces the count in the accessibility label', () => {
    expect(src).toContain("${moreLabel ? ` ${moreLabel}.` : ''} Open Now & Next.");
  });
});
