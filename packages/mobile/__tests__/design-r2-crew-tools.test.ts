// Source-level guards for the round 2 crew tools and Now surface fixes. Mobile vitest
// runs in plain node with no RN renderer, so these read the files directly.
import { read } from './read-source';

describe('section headings', () => {
  it('SectionLabel is a header for the VoiceOver rotor and TalkBack', () => {
    expect(read('components/SectionLabel.tsx')).toContain('accessibilityRole="header"');
  });
});

describe('Plan tab', () => {
  const src = read('components/crew/CrewPlanTab.tsx');

  it('says what each count means on the section badge, with no jump chip above', () => {
    expect(src).toContain("`${openPollCount} open ${openPollCount === 1 ? 'poll' : 'polls'}`");
    expect(src).toContain("`${packingLeft} packing ${packingLeft === 1 ? 'item' : 'items'} unclaimed`");
    expect(src).toContain("`${rideCount} ${rideCount === 1 ? 'ride' : 'rides'} on the board`");
    expect(src).not.toMatch(/plan-index|planIndex|Jump to/);
  });

  it('makes the count badges accessible so iOS reads their labels', () => {
    expect(src).not.toMatch(/<CountBadge\s+accessibilityLabel/);
    expect(src.match(/accessible/g)!.length).toBeGreaterThanOrEqual(4);
  });

  it('scrolls to the packing form, and opens the poll and ride forms in a sheet', () => {
    expect(src).toMatch(/<CrewPacking\b[^>]*onFormShown=\{scrollToPackingForm\}/);
    expect(read('components/CrewPacking.tsx')).toContain('useFormShown(');
    for (const f of ['CrewPolls', 'CrewRides']) {
      expect(read(`components/${f}.tsx`)).toContain('<CrewFormSheet');
    }
  });

  it('measures the packing section in the scroll body and adds the form offset', () => {
    expect(src).toContain('const body = planScrollRef.current?.getInnerViewRef();');
    expect(src).toContain('const section = packingRef.current;');
    expect(src).toMatch(
      /section\.measureLayout\(body, \(_x, top\) =>\s*planScrollRef\.current\?\.scrollTo\(\{ y: Math\.max\(0, top \+ y - t\.spacing\[2\]\),/,
    );
    // No other ref may stand between the measured section and its list.
    expect(src).toMatch(/<View ref=\{packingRef\}(?:(?!ref=)[\s\S])*<CrewPacking\b/);
  });
});

describe('Find tab', () => {
  it('measures the meeting points in the scroll body and adds the form offset', () => {
    const src = read('components/crew/CrewFindTab.tsx');
    expect(src).toContain('const body = scrollRef.current?.getInnerViewRef();');
    expect(src).toMatch(
      /meetingPointsRef\.current\?\.measureLayout\(body, \(_x, top\) =>\s*scrollRef\.current\?\.scrollTo\(\{ y: Math\.max\(0, top \+ y - t\.spacing\[2\]\),/,
    );
    expect(src).toMatch(/ref=\{meetingPointsRef\}(?:(?!ref=)[\s\S])*<CrewMeetingPoints\b/);
  });
});

describe('Crew forms', () => {
  it('rides accept a day and time on their own', () => {
    // The rule itself is unit tested in shared crewLogistics.test.ts.
    const src = read('components/CrewRides.tsx');
    expect(src).toContain('{ driver, direction, day: dayDate, time, seats, departFrom, departAt, note }');
    expect(src).toContain('const canCreate = request !== null;');
  });

  it('error and hint text is caption, not micro', () => {
    const exp = read('components/CrewExpenses.tsx');
    expect(exp).toMatch(/errorText: \{\s*\.\.\.typeStyle\('caption'\)/);
    expect(exp).toMatch(/splitHint: \{\s*\.\.\.typeStyle\('caption'\)/);
    const mp = read('components/CrewMeetingPoints.tsx');
    expect(mp).toMatch(/pointStage: \{\s*\.\.\.typeStyle\('caption'\)/);
    expect(mp).toMatch(/pointTime: \{\s*\.\.\.typeStyle\('caption'\)/);
  });

  it('errors reach VoiceOver through the alert role', () => {
    expect(read('components/CrewExpenses.tsx')).toContain('accessibilityRole="alert"');
    expect(read('components/CrewPolls.tsx')).toContain('accessibilityRole="alert"');
  });

  it('meeting point chips and Undo payment reach 44pt', () => {
    expect(read('components/CrewMeetingPoints.tsx')).toMatch(/typeChip: \{[^}]*minHeight: 44/s);
    expect(read('components/CrewExpenses.tsx')).toMatch(/undoButton: \{\s*minHeight: t\.minTarget/);
    expect(read('components/CrewPacking.tsx')).toMatch(/renameTarget: \{[^}]*minHeight: 44/s);
  });

  it('settle-up tells a payer when the payee apps do not support the currency', () => {
    expect(read('components/CrewExpenses.tsx')).toContain("payment apps don't support ${currency}");
  });
});

describe('Now surface', () => {
  it('the caught toggle name contains its visible label and reports checked state', () => {
    const src = read('components/CaughtNowCard.tsx');
    expect(src).toContain('`Caught it, ${artist}`');
    expect(src).toContain('accessibilityRole="togglebutton"');
    expect(src).toContain('checked: selected');
  });

  it('weather range shows a zero, like web', () => {
    expect(read('components/WeatherStrip.tsx')).toContain('weather.todayHigh != null && weather.todayLow != null');
  });

  it('SOS rows are tinted, named and announced', () => {
    const src = read('components/NowSurface.tsx');
    expect(src).toContain('`${row.name}, SOS`');
    expect(src).toContain('crewRowSos');
    expect(src).toContain('`SOS from ');
  });

  it('the festival name and live heading are headers', () => {
    expect(read('app/festival-mode.tsx')).toMatch(/festivalName\} accessibilityRole="header"/);
    expect(read('components/NowSurface.tsx')).toMatch(/accessibilityRole="header">\s*<LiveDot/);
  });
});
