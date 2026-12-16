import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const src = readFileSync(join(__dirname, '..', 'components', 'CrewMeetingPoints.tsx'), 'utf8');

describe('R6-87: Meet at without festival days', () => {
  it('renders the Meet at block whether or not the festival has days', () => {
    expect(src).not.toContain('{days.length > 0 ? (\n            <View style={styles.meetAtBlock}>');
    expect(src).toContain('Meet at (optional)');
  });

  it('shows a date row with the native date picker when there are no days', () => {
    expect(src).toContain('!hasDays ? (');
    expect(src).toMatch(/DateTimePickerAndroid\.open\(\{[^}]*mode: 'date'/s);
    expect(src).toContain('mode="date"');
  });

  it('builds meetAt in the device-local zone through the shared helper', () => {
    expect(src).toContain('meetAtForLocalDate(freeDate, time.hours, time.minutes)');
  });

  it('keeps the canCreate, pastTime and timeTouched rules', () => {
    expect(src).toContain('(dayIndex === null || !!time) && (freeDate === null || !!time) && !pastTime');
    expect(src).toContain('meetAtIsPast(meetAt, recursDaily, nowMs)');
    expect(src).toContain('...(timeTouched ? timeFields : {})');
  });
});

describe('R5-104: no Directions on a finished one-off point', () => {
  it('hides Directions when isPast and not recurring', () => {
    expect(src).toContain('{isPast && !point.recurs_daily ? null : (');
  });
});

describe('R6gaps-70: shared retry label', () => {
  it('uses RETRY_LABEL for the past-points retry', () => {
    expect(src).toContain('{RETRY_LABEL}');
    expect(src).not.toContain('>Retry</Text>');
  });
});
