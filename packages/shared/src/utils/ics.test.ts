import { describe, it, expect } from 'vitest';
import { buildPicksIcsExport, describeIcsExport, foldIcsLine } from './ics';
import type { FestivalSet, Stage } from '../types';

const stages = [{ id: 'st1', name: 'Main' }] as unknown as Stage[];
const mk = (over: Record<string, unknown>) => ({ stageId: 'st1', artist: 'Artist', ...over }) as unknown as FestivalSet;
const run = (sets: FestivalSet[], extra: Record<string, unknown> = {}) =>
  buildPicksIcsExport({
    festival: { id: 'f1', name: 'Fest' },
    sets,
    stages,
    picks: Object.fromEntries(sets.map((s) => [s.id, 'must' as const])),
    ...extra,
  });

describe('foldIcsLine', () => {
  it('folds at 75 octets on code-point boundaries and unfolds to the original', () => {
    const line = 'SUMMARY:' + '\u{1F389}'.repeat(30) + '\u65E5\u672C\u8A9E'.repeat(10);
    const folded = foldIcsLine(line);
    const encoder = new TextEncoder();
    for (const part of folded.split('\r\n')) expect(encoder.encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, '')).toBe(line);
  });
  it('leaves a short ASCII line alone', () => {
    expect(foldIcsLine('SUMMARY:Short')).toBe('SUMMARY:Short');
  });
});

describe('buildPicksIcsExport', () => {
  it('writes a timed event', () => {
    const r = run([mk({ id: 'a', date: '2026-06-01', startTime: '20:00', endTime: '21:30' })]);
    expect(r).toMatchObject({ timed: 1, timeTba: 0, skipped: 0 });
    expect(r.ics).toContain('DTSTART:20260601T200000');
    expect(r.ics).toContain('DTEND:20260601T213000');
    expect(r.ics).toContain('DESCRIPTION:Fest · Must See');
    expect(r.ics).not.toContain('VALARM');
  });

  it('writes a TBA pick as an all-day event', () => {
    const r = run([mk({ id: 'a', date: '2026-06-30' })]);
    expect(r).toMatchObject({ timed: 0, timeTba: 1 });
    expect(r.ics).toContain('DTSTART;VALUE=DATE:20260630');
    expect(r.ics).toContain('DTEND;VALUE=DATE:20260701');
    expect(r.ics).toContain('SUMMARY:Artist (time TBA)');
  });

  it('skips a set with no valid date', () => {
    const r = run([mk({ id: 'a', startTime: '20:00', endTime: '21:00' })]);
    expect(r).toMatchObject({ timed: 0, timeTba: 0, skipped: 1 });
    expect(r.ics).not.toContain('BEGIN:VEVENT');
  });

  it('defaults a missing end to 60 minutes, across midnight too', () => {
    expect(run([mk({ id: 'a', date: '2026-06-01', startTime: '20:00' })]).ics).toContain('DTEND:20260601T210000');
    expect(run([mk({ id: 'a', date: '2026-06-01', startTime: '23:30' })]).ics).toContain('DTEND:20260602T003000');
  });

  it('rolls a past-midnight end to the next day', () => {
    const r = run([mk({ id: 'a', date: '2026-06-01', startTime: '23:30', endTime: '01:00' })]);
    expect(r.ics).toContain('DTEND:20260602T010000');
  });

  it('puts a set that starts before 06:00 on the next calendar date', () => {
    const r = run([mk({ id: 'a', date: '2026-07-10', startTime: '00:30', endTime: '02:00' })]);
    expect(r.ics).toContain('DTSTART:20260711T003000');
    expect(r.ics).toContain('DTEND:20260711T020000');
    expect(run([mk({ id: 'a', date: '2026-07-10', startTime: '05:30' })]).ics).toContain('DTEND:20260711T063000');
  });

  it('writes 60 as "1 hour" and gives Must See picks the default lead', () => {
    const sets = [
      mk({ id: 'a', date: '2026-06-01', startTime: '20:00', endTime: '21:00' }),
      mk({ id: 'b', date: '2026-06-01', startTime: '22:00', endTime: '23:00' }),
    ];
    const r = run(sets, { reminders: { a: 60 }, mustSeeLead: 30 });
    expect(r.ics).toContain('DESCRIPTION:Artist starts in 1 hour');
    expect(r.ics).toContain('TRIGGER:-PT30M');
  });

  it('adds an alarm for a positive reminder only', () => {
    const sets = [
      mk({ id: 'a', date: '2026-06-01', startTime: '20:00', endTime: '21:00' }),
      mk({ id: 'b', date: '2026-06-01', startTime: '22:00', endTime: '23:00' }),
    ];
    const r = run(sets, { reminders: { a: 15, b: 0 } });
    expect(r.ics.match(/BEGIN:VALARM/g)).toHaveLength(1);
    expect(r.ics).toContain('TRIGGER:-PT15M');
    expect(r.ics).toContain('DESCRIPTION:Artist starts in 15 min');
    expect(r.ics.indexOf('STATUS:CONFIRMED')).toBeLessThan(r.ics.indexOf('BEGIN:VALARM'));
  });

  it('puts the note on line two and keeps the UID', () => {
    const r = run([mk({ id: 'a', date: '2026-06-01', startTime: '20:00', endTime: '21:00' })], {
      notes: { a: 'meet at bar' },
      origin: 'x.test',
    });
    expect(r.ics).toContain('DESCRIPTION:Fest · Must See\\nmeet at bar');
    expect(r.ics).toContain('UID:a-f1@x.test');
  });

  it('names the calendar, the place and the file in one form, and keeps the UID', () => {
    const sets = [mk({ id: 'a', date: '2026-06-01', startTime: '20:00', endTime: '21:00' })];
    const r = run(sets, { festival: { id: 'f1', name: 'Moonlit Orchard Fest 2027', location: 'Orlando' } });
    expect(r.ics).toContain('X-WR-CALNAME:Moonlit Orchard Fest 2027 · My picks\r\n');
    expect(r.ics).toContain('LOCATION:Main\\, Orlando\r\n');
    expect(r.ics).toContain('UID:a-f1@festie.us\r\n');
    expect(r.fileName).toBe('festie-moonlit-orchard-fest-2027-picks.ics');
  });

  it('keeps a safe file name for accented, right-to-left, long and missing festival names', () => {
    const fileName = (name?: string) => run([], { festival: { id: 'f1', name } }).fileName;
    expect(fileName('Été Électro!')).toBe('festie-ete-electro-picks.ics');
    expect(fileName('פסטיבל הירח')).toBe('festie-picks.ics');
    expect(fileName('A'.repeat(200))).toBe(`festie-${'a'.repeat(60)}-picks.ics`);
    expect(fileName(undefined)).toBe('festie-picks.ics');
  });

  it('names the priority alone when the festival has no name', () => {
    const sets = [mk({ id: 'a', date: '2026-06-01', startTime: '20:00', endTime: '21:00' })];
    const opts = { festival: { id: 'f1' }, sets, stages, picks: { a: 'maybe' as const } };
    expect(buildPicksIcsExport(opts).ics).toContain('DESCRIPTION:Maybe');
  });

  it('titles a set "Set" when it has no artist and every artists name is empty', () => {
    const sets = [mk({ id: 'a', date: '2026-06-01', startTime: '20:00', artist: undefined, artists: [{ name: '' }] })];
    expect(run(sets).ics).toContain('SUMMARY:Set\r\n');
  });
});

describe('describeIcsExport', () => {
  const r = (timed: number, timeTba: number, skipped: number) => ({ ics: '', timed, timeTba, skipped });
  it('handles zero', () => {
    expect(describeIcsExport(r(0, 0, 2))).toBe('None of your picks have a date yet, so there was nothing to add.');
  });
  it('handles singular and plural', () => {
    expect(describeIcsExport(r(1, 0, 0))).toBe('Added 1 set to your calendar file.');
    expect(describeIcsExport(r(18, 3, 0))).toBe(
      'Added 21 sets to your calendar file. 3 have no set time yet, so they are all-day events.',
    );
    expect(describeIcsExport(r(0, 1, 1))).toBe(
      'Added 1 set to your calendar file. 1 has no set time yet, so it is an all-day event. 1 set was left out because its day has no date.',
    );
    expect(describeIcsExport(r(2, 0, 3))).toContain('3 sets were left out because their days have no date.');
  });
});

describe('buildPicksIcsExport time zone', () => {
  const festival = (timeZone?: string | null) => ({ id: 'f1', name: 'Fest', timeZone });
  const sets = [mk({ id: 'a', date: '2026-06-05', startTime: '20:00', endTime: '21:30' })];
  const picks = { a: 'must' as const };

  it('exports the absolute UTC instant of a New York set', () => {
    const { ics } = buildPicksIcsExport({ festival: festival('America/New_York'), sets, stages, picks });
    expect(ics).toContain('DTSTART:20260606T000000Z');
    expect(ics).toContain('DTEND:20260606T013000Z');
  });

  it('keeps floating times when the zone is missing or unknown', () => {
    for (const tz of [undefined, null, 'Not/AZone']) {
      expect(buildPicksIcsExport({ festival: festival(tz), sets, stages, picks }).ics).toContain('DTSTART:20260605T200000\r\n');
    }
  });
});
