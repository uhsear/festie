import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('design sweep r3: Now & Next', () => {
  const surface = read('components/NowSurface.tsx');
  const screen = read('app/festival-mode.tsx');

  it('waits for the balance before the wrap-up card says settled', () => {
    // When the balance is ready is tested in shared useDayOf.test.ts.
    expect(screen).toContain('useWrapUpBalance(crewId, after, user?.id)');
    expect(screen).toContain("balanceFailed={balanceLoad === 'failed'}");
    expect(surface).toContain('wrapUpBalanceLine(balance, balanceFailed)');
    expect(surface).not.toContain('settleUpLine(');
  });

  it('shows no crew prompt after the festival ends', () => {
    expect(screen).toContain('!user && after ? null');
    expect(screen).toContain(") : after ? null : crewStatus === 'loading' ? (");
  });

  it('shows the clock only when the festival zone differs from the phone, and never after the festival', () => {
    expect(screen).toMatch(/\{timeLabel && !after \? \(\s*<View style=\{\[styles\.clockWrap/);
    expect(screen.match(/styles\.clock\}/g)).toHaveLength(1);
  });

  it('keeps only the low power chip in the header after the festival', () => {
    expect(screen).toMatch(
      /\{after \? \(\s*<LowPowerIndicator \/>\s*\) : \(\s*<View style=\{styles\.metaRow\}>\s*<FreshnessChip surface="schedule" \/>\s*\{user && hasScheduleToSave \? <OfflineStatusChip \/> : null\}\s*<LowPowerIndicator \/>/,
    );
  });

  it('keeps the Daylight switch after the festival only for a guest who turned Daylight on', () => {
    expect(screen).toContain("{after && (user || theme !== 'daylight') ? null : <DaylightToggle />}");
  });

  it('caps Dynamic Type on the lead roles', () => {
    for (const role of ['display-xl', 'display-lg', 'heading', 'title']) {
      expect(surface).toContain(`typeScaleCap('${role}')`);
    }
  });

  it('stacks the live card row at large text', () => {
    expect(surface).toContain('largeText && s.liveRowStacked');
    expect(surface).toContain("liveRowStacked: { flexDirection: 'column'");
  });

  it('marks the crew prompt and wrap-up titles as headings', () => {
    expect(surface.match(/style=\{s\.quietTitle\} accessibilityRole="header"/g)).toHaveLength(2);
  });

  it('reads a crew row as one stop', () => {
    expect(surface).toContain('freshnessA11y(row)');
  });

  it('drops the repeated start time on far-off Up Next rows', () => {
    expect(surface).toContain('startsInIsRelative(start, nowMs)');
    expect(surface).toContain('fmtZonedWeekday(start, timeZone)');
  });

  it('shows a skeleton while the festival loads and uses the shared none copy', () => {
    expect(screen).toContain('<Skeleton card');
    expect(screen).toContain('COPY.festivalLoad.noneBody');
  });

  it('weather card matches the other cards and names itself where a screen reader lands', () => {
    const weather = read('components/WeatherStrip.tsx');
    // A label on a non-accessible View is never announced, so the name rides on the first focusable line.
    expect(weather).toContain('accessibilityLabel={`Weather, ${nowLine}`}');
    expect(weather).not.toContain('accessibilityRole="summary" accessibilityLabel="Weather"');
    expect(weather).toContain('borderWidth: 1');
    expect(weather).toContain('t.radii.default');
  });
});

describe('design sweep r6: Now & Next', () => {
  const surface = read('components/NowSurface.tsx');
  const screen = read('app/festival-mode.tsx');
  const caught = read('components/CaughtNowCard.tsx');

  it('passes festivalsLoaded so an empty catalogue resolves to the empty state', () => {
    expect(screen).toContain('useFestivalDataStore((s) => s.festivalsLoaded)');
    expect(screen).toContain('error: festivalsError, festivalsLoaded })');
  });

  it('pulls to refresh the festival and the crew day-of data', () => {
    expect(screen).toContain('<RefreshControl');
    // What it reloads is tested in shared useDayOf.test.ts.
    expect(screen).toContain('await refreshDayOf(currentFestival.id, crewId, crewStatus, retryCrews);');
  });

  it('keeps one caught label and names the artist in announcements', () => {
    expect(caught).toContain('accessibilityLabel={`Caught it, ${artist}`}');
    expect(caught).toContain('`Marked ${artist} as caught`');
    expect(caught).toContain("Couldn't check your marks.");
  });

  it('announces the skeleton and the crew loading and failed prompts', () => {
    expect(screen).toContain('accessibilityLiveRegion="polite"');
    expect(screen).toContain('live="assertive"');
    expect(surface).toContain('accessibilityLiveRegion={live}');
  });

  it('uses COPY names', () => {
    expect(surface).toContain('{COPY.wrap.crewName} with {crewName}');
    expect(screen).toContain('COPY.nowNext.name');
  });

  it('opens the Crew Wrap tab from its card, with no other crew buttons', () => {
    expect(surface).toContain('<Button label={COPY.wrap.openCrew} variant="secondary" onPress={onCrewWrap} />');
    expect(screen).toContain("onCrewWrap={() => router.push({ pathname: '/wrap', params: { festival: currentFestival.id, tab: 'crew' } })}");
    expect(surface).not.toContain('Manage crew');
    expect(surface).not.toContain('See expenses');
  });
});
