import { describe, it, expect } from 'vitest';
import {
  LINEUP_STATUS_LABEL,
  parseLineupTable,
  daysAnnouncementSummary,
  daysAnnounceQueuedText,
  announcementEmailNote,
  lineupAudienceSummary,
  looksLikeHeader,
  autoMapColumns,
  mappingProblems,
  missingFromFileNote,
  toImportRows,
  planSummary,
  columnLetter,
  defaultUpdateExisting,
  updateOffBanner,
  buildResultCsv,
  buildLineupCsv,
  defaultMapping,
  LINEUP_SAMPLE_CSV,
  LEGACY_COLUMN_ORDER,
  groupPlanRows,
  importBlocked,
  parseNameList,
  withArtistChoice,
  lineupSizeProblem,
  lineupRowLimitProblem,
  type LineupImportPlanRow,
} from './lineupImport';

describe('parseLineupTable', () => {
  it('parses a Google Sheets paste (tabs)', () => {
    const r = parseLineupTable('Artist\tStage\nKai\tMain\n');
    expect(r.delimiter).toBe('\t');
    expect(r.rows).toEqual([['Artist', 'Stage'], ['Kai', 'Main']]);
  });

  it('keeps a quoted comma and a quoted line break', () => {
    const r = parseLineupTable('artist,stage\n"Smith, J","Main\nStage"\n');
    expect(r.rows[1]).toEqual(['Smith, J', 'Main\nStage']);
  });

  it('parses a semicolon file', () => {
    const r = parseLineupTable('artist;stage;day\nKai;Main;Fri\n');
    expect(r.delimiter).toBe(';');
    expect(r.rows[1]).toEqual(['Kai', 'Main', 'Fri']);
  });

  it('strips a BOM', () => {
    expect(parseLineupTable('﻿artist,day\nKai,Fri')!.rows[0]![0]).toBe('artist');
  });
});

describe('lineup import input checks', () => {
  it('reports no error for a one-column file, where no delimiter can be guessed', () => {
    const r = parseLineupTable('artist\nKai\nMira\n');
    expect(r.rows).toEqual([['artist'], ['Kai'], ['Mira']]);
    expect(r.errors).toEqual([]);
  });

  it('still reports a stray quote', () => {
    expect(parseLineupTable('artist,day\nKai,Fri\n"Mira,Sat\n').errors).toEqual(['Line 3: Quoted field unterminated']);
  });

  it('refuses multi-byte text over 200,000 bytes, however few characters it has', () => {
    const text = '\u00e9'.repeat(100_001);
    expect(lineupSizeProblem(new TextEncoder().encode(text).length)).toBe('This is larger than 200 KB. Split it and import it in parts.');
    expect(lineupSizeProblem(200_000)).toBeNull();
  });

  it('refuses more than 500 rows or names', () => {
    expect(lineupRowLimitProblem(500, 'rows')).toBeNull();
    expect(lineupRowLimitProblem(501, 'rows')).toBe('This file has 501 rows. The limit is 500. Split the file and import it in parts.');
    expect(lineupRowLimitProblem(501, 'names')).toBe('That list has 501 names. The limit is 500. Split it and import it in parts.');
  });
});

describe('parseLineupTable line numbers', () => {
  it('counts skipped blank lines and quoted line breaks', () => {
    const r = parseLineupTable('artist,day\n\nKai,Fri\n"Mira\nX",Sat\n\nNight Owl,Sun\n');
    expect(r.delimiter).toBe(',');
    expect(r.rows.map((x) => x[0])).toEqual(['artist', 'Kai', 'Mira\nX', 'Night Owl']);
    expect(r.lines).toEqual([1, 3, 4, 7]);
    expect(toImportRows(r.rows, { artist: 0, day: 1 }, true, r.lines).map((x) => x.row)).toEqual([3, 4, 7]);
  });
});

describe('column mapping', () => {
  it('maps ARTIST, Start Time and Stage Name', () => {
    const m = autoMapColumns(['ARTIST', 'Start Time', 'Stage Name', 'Day']);
    expect(m).toMatchObject({ artist: 0, startTime: 1, stage: 2, day: 3 });
  });

  it('uses no column twice', () => {
    const m = autoMapColumns(['time', 'start']);
    expect(m.startTime).toBe(0);
    expect(m.endTime).toBeUndefined();
  });

  it('detects headers and reports problems', () => {
    expect(looksLikeHeader(['Kai', 'Main'])).toBe(false);
    expect(looksLikeHeader(['Act', 'x'])).toBe(true);
    expect(mappingProblems({})).toEqual(['Choose the column that holds the artist.']);
    expect(mappingProblems({ artist: 0, date: 1 })).toEqual([]);
  });
});

describe('LINEUP_SAMPLE_CSV', () => {
  it('parses to 3 rows with no mapping problems', () => {
    const { rows } = parseLineupTable(LINEUP_SAMPLE_CSV);
    const mapping = autoMapColumns(rows[0] ?? []);
    expect(mappingProblems(mapping)).toEqual([]);
    const out = toImportRows(rows, mapping, looksLikeHeader(rows[0] ?? []));
    expect(out).toHaveLength(3);
    expect(out[1]).toEqual({
      row: 3,
      artist: 'Kai b2b Mira',
      stage: 'Forest',
      day: 'Friday',
      date: '2026-08-21',
      startTime: '23:30',
      endTime: '01:30',
    });
  });
});

describe('toImportRows', () => {
  it('leaves out unmapped fields and sends "" for blank mapped cells', () => {
    const out = toImportRows([['Kai', '', 'x'], ['', '', ''], ['Mira', 'Main']], { artist: 0, stage: 1 }, false);
    expect(out).toEqual([
      { row: 1, artist: 'Kai', stage: '' },
      { row: 3, artist: 'Mira', stage: 'Main' },
    ]);
    expect(out[0]).not.toHaveProperty('day');
  });

  it('works headerless with the legacy order', () => {
    const out = toImportRows([['Kai', 'Main', 'Fri', '20:00', '21:00']], LEGACY_COLUMN_ORDER, false);
    expect(out[0]).toMatchObject({ artist: 'Kai', stage: 'Main', day: 'Fri', startTime: '20:00', endTime: '21:00' });
  });
});

describe('defaultMapping', () => {
  it('maps a headerless table only to columns that exist', () => {
    expect(defaultMapping([['Kai', 'Main', 'Fri'], ['Mira', 'Forest']], false)).toEqual({ artist: 0, stage: 1, day: 2 });
  });

  it('auto-maps a header row, including set_id', () => {
    expect(defaultMapping([['set_id', 'artist', 'day']], true)).toEqual({ setId: 0, artist: 1, day: 2 });
  });
});

describe('buildLineupCsv', () => {
  it('writes one row per set that parses and maps back to the same values', () => {
    const csv = buildLineupCsv({
      b2bSeparator: 'vs',
      stages: [{ id: 'st1', name: 'Main, North' }],
      days: [
        {
          label: 'Friday',
          date: '2026-08-21',
          sets: [
            { id: 's1', artist: 'Kai vs Mira', artists: [{ name: 'Kai' }, { name: 'Mira' }], stageId: 'st1', startTime: '23:30', endTime: '01:30' },
            { id: 's2', artist: 'Solo', stageId: '', startTime: null, endTime: null },
          ],
        },
        { label: '', date: '2026-08-22', sets: [{ id: 's3', artist: 'Dawn', stageId: 'st1', startTime: 'TBA', endTime: null }] },
      ],
    });
    const parsed = parseLineupTable(csv);
    const rows = toImportRows(parsed.rows, defaultMapping(parsed.rows, true), true, parsed.lines);
    expect(rows).toEqual([
      { row: 2, setId: 's1', day: 'Friday', stage: 'Main, North', artist: 'Kai vs Mira', startTime: '23:30', endTime: '01:30' },
      { row: 3, setId: 's2', day: 'Friday', stage: '', artist: 'Solo', startTime: '', endTime: '' },
      { row: 4, setId: 's3', day: '2026-08-22', stage: 'Main, North', artist: 'Dawn', startTime: '', endTime: '' },
    ]);
  });
});

describe('buildLineupCsv: formula names', () => {
  it('prefixes a name that starts like a formula, and the parser takes the prefix off again', () => {
    const names = ['=SUM(1)', '+Kai', '-Mira', '@Zed'];
    const csv = buildLineupCsv({
      days: [{ label: 'Friday', sets: names.map((artist, i) => ({ id: `s${i}`, artist, stageId: '', startTime: null, endTime: null })) }],
    });
    expect(csv).toContain("'=SUM(1)");
    const parsed = parseLineupTable(csv);
    expect(toImportRows(parsed.rows, defaultMapping(parsed.rows, true), true, parsed.lines).map((r) => r.artist)).toEqual(names);
  });
});

describe('buildLineupCsv: announced acts', () => {
  const act = (id: string, names: string[], extra: Record<string, unknown> = {}) => ({
    id,
    artists: names.map((name) => ({ name, links: {} })),
    displayName: null,
    tier: null,
    dayDate: null,
    status: 'announced' as const,
    announcedAt: '2026-11-01',
    linkedSetIds: [],
    ...extra,
  });
  const festival = {
    b2bSeparator: 'vs',
    stages: [{ id: 'st1', name: 'Main' }],
    days: [
      { label: 'Friday', date: '2026-08-21', sets: [{ id: 's1', artist: 'Kai', stageId: 'st1', startTime: '20:00', endTime: '21:00' }] },
      { label: '', date: '2026-08-22', sets: [] },
    ],
    lineup: [
      act('a', ['Kai'], { dayDate: '2026-08-21' }),
      act('b', ['Mira', 'Zed'], { dayDate: '2026-08-21', displayName: 'Mira and Zed' }),
      act('c', ['Dawn'], { dayDate: '2026-08-22' }),
      act('d', ['Nova']),
      act('e', ['Gone'], { dayDate: '2026-08-21', status: 'cancelled' as const }),
      act('f', ['Old'], { dayDate: '2026-12-01' }),
      act('g', ['Linked'], { linkedSetIds: ['s1'] }),
    ],
  };
  const rowsOf = (f: typeof festival) => {
    const parsed = parseLineupTable(buildLineupCsv(f));
    return toImportRows(parsed.rows, defaultMapping(parsed.rows, true), true, parsed.lines);
  };

  it('adds a row with no set id, stage or times for each act that no set covers and is not cancelled', () => {
    expect(rowsOf(festival)).toEqual([
      { row: 2, setId: 's1', day: 'Friday', stage: 'Main', artist: 'Kai', startTime: '20:00', endTime: '21:00' },
      { row: 3, setId: '', day: 'Friday', stage: '', artist: 'Mira vs Zed', startTime: '', endTime: '' },
      { row: 4, setId: '', day: '2026-08-22', stage: '', artist: 'Dawn', startTime: '', endTime: '' },
      { row: 5, setId: '', day: '', stage: '', artist: 'Nova', startTime: '', endTime: '' },
      { row: 6, setId: '', day: '', stage: '', artist: 'Old', startTime: '', endTime: '' },
    ]);
  });

  it('gives an act the date when another day has the same label, and keeps the label on set rows', () => {
    const twoWeekends = { ...festival, days: [festival.days[0]!, { label: 'friday ', date: '2026-08-22', sets: [] }] };
    expect(rowsOf(twoWeekends).map((r) => [r.artist, r.day])).toEqual([
      ['Kai', 'Friday'],
      ['Mira vs Zed', '2026-08-21'],
      ['Dawn', '2026-08-22'],
      ['Nova', ''],
      ['Old', ''],
    ]);
  });

  it('leaves the CSV unchanged for a festival with no lineup', () => {
    const { lineup: _lineup, ...bare } = festival;
    expect(buildLineupCsv(bare)).toBe(buildLineupCsv({ ...bare, lineup: [] }));
    expect(rowsOf({ ...festival, lineup: [] } as typeof festival)).toHaveLength(1);
  });
});

describe('planSummary', () => {
  const c = { new: 0, changed: 0, unchanged: 0, error: 0, skipped: 0, newStages: 0, newDays: 0 };
  it('says nothing to change when all zero', () => {
    expect(planSummary(c, false)).toBe('Nothing to change.');
  });
  it('covers every part with update off', () => {
    expect(planSummary({ new: 1, changed: 1, unchanged: 1, error: 1, skipped: 2, newStages: 1, newDays: 2 }, false)).toBe(
      'Add 1 set. Leave 2 matching sets as they are. Create 1 stage. Create 2 days. Skip 2 rows that name another day. 1 row has errors.',
    );
  });
  it('covers update on', () => {
    expect(planSummary({ ...c, new: 3, changed: 2, error: 2 }, true)).toBe(
      'Add 3 sets. Update 2. 2 rows have errors.',
    );
  });
});

describe('update default and banner', () => {
  it('defaults Update on only when a set_id column is mapped', () => {
    expect(defaultUpdateExisting({ artist: 0, setId: 1 })).toBe(true);
    expect(defaultUpdateExisting({ artist: 0, day: 1 })).toBe(false);
  });
  it('shows the banner only for changed rows with Update off', () => {
    expect(updateOffBanner({ changed: 3 }, false)).toBe('3 rows change existing sets or announced acts. Turn on Update to apply them.');
    expect(updateOffBanner({ changed: 1 }, false)).toBe('1 row changes existing sets or announced acts. Turn on Update to apply them.');
    expect(updateOffBanner({ changed: 3 }, true)).toBeNull();
    expect(updateOffBanner({ changed: 0 }, false)).toBeNull();
  });
});

describe('buildResultCsv', () => {
  it('writes the header and quotes commas', () => {
    const csv = buildResultCsv({
      importId: 'i',
      created: 1,
      updated: 0,
      unchanged: 0,
      skipped: 0,
      newStages: 0,
      newDays: 0,
      spotifyMatched: 0,
      warnings: [],
      rows: [{ row: 2, status: 'created', setId: 's1', artist: 'Smith, J', message: 'ok' }],
    });
    expect(csv.split(/\r?\n/)).toEqual(['row,status,set_id,artist,message', '2,created,s1,"Smith, J",ok']);
  });
});

describe('P6 columns', () => {
  it('maps a link column per platform, the display name and the artist id from a header', () => {
    const m = autoMapColumns(['Artist', 'Spotify', 'SoundCloud', 'Instagram', 'X', 'TikTok', 'Facebook', 'Website', 'Display name', 'Artist ID', 'Link']);
    expect(m).toEqual({
      artist: 0, spotify: 1, soundcloud: 2, instagram: 3, twitter: 4, tiktok: 5, facebook: 6, website: 7, displayName: 8, artistId: 9, link: 10,
    });
  });

  it('keeps the old single link header mapped to the link field', () => {
    expect(autoMapColumns(['artist', 'url'])).toEqual({ artist: 0, link: 1 });
  });

  it('sends platform links, display name and artist id as typed', () => {
    const out = toImportRows([['Kai', 'https://soundcloud.com/kai', 'Kai Live', 'ar-1']], { artist: 0, soundcloud: 1, displayName: 2, artistId: 3 }, false);
    expect(out).toEqual([{ row: 1, artist: 'Kai', soundcloud: 'https://soundcloud.com/kai', displayName: 'Kai Live', artistId: 'ar-1' }]);
  });
});

describe('mappingProblems with no day column', () => {
  it('accepts names only, announced rows', () => {
    expect(mappingProblems({ artist: 0 })).toEqual([]);
    expect(mappingProblems({ artist: 0, instagram: 1 })).toEqual([]);
  });

  it('asks for a day when a stage or a time is mapped, unless a set id names the set', () => {
    const message = 'Choose a Day or a Date column, or leave Stage and the times unmapped to add announced names.';
    expect(mappingProblems({ artist: 0, stage: 1 })).toEqual([message]);
    expect(mappingProblems({ artist: 0, startTime: 1 })).toEqual([message]);
    expect(mappingProblems({ artist: 0, startTime: 1, setId: 2 })).toEqual([]);
    expect(mappingProblems({ artist: 0, startTime: 1, day: 2 })).toEqual([]);
  });
});

describe('parseNameList', () => {
  it('makes one row per line, with the line as the row number, and skips blanks and headings', () => {
    expect(parseNameList('Alok\n\n# Friday\r\n- Kai b2b Mira\n2. Sub Focus  \n')).toEqual([
      { row: 1, artist: 'Alok' },
      { row: 4, artist: 'Kai b2b Mira' },
      { row: 5, artist: 'Sub Focus' },
    ]);
  });

  it('keeps a comma inside a name', () => {
    expect(parseNameList('Above & Beyond, live')).toEqual([{ row: 1, artist: 'Above & Beyond, live' }]);
  });

  it('turns a 118-act list into 118 rows that need no mapping', () => {
    const text = Array.from({ length: 118 }, (_, i) => `Act ${i}`).join('\n');
    const rows = parseNameList(text);
    expect(rows).toHaveLength(118);
    expect(rows.every((r) => Object.keys(r).join() === 'row,artist')).toBe(true);
  });
});

describe('withArtistChoice', () => {
  const rows = [{ row: 2, artist: 'Nina Kraviz vs Kai' }, { row: 3, artist: 'Alok' }];
  it('sets the id of one name and keeps the other positions', () => {
    const first = withArtistChoice(rows, 2, 1, 'ar-kai');
    expect(first[0]!.artistId).toBe('|ar-kai');
    expect(withArtistChoice(first, 2, 0, 'ar-ru')[0]!.artistId).toBe('ar-ru|ar-kai');
    expect(first[1]).toBe(rows[1]);
  });
});

describe('groupPlanRows', () => {
  const base = { artists: ['A'], changes: [], errors: [], warnings: [] };
  const r = (row: number, extra: Partial<LineupImportPlanRow>): LineupImportPlanRow => ({ row, status: 'new', ...base, ...extra });
  const rows: LineupImportPlanRow[] = [
    r(1, { resolutions: [{ name: 'A', outcome: 'new' }] }),
    r(2, { resolutions: [{ name: 'A', outcome: 'existing', artistId: 'ar-1' }] }),
    r(3, { status: 'error', errors: [{ field: 'artist', code: 'needs_choice', message: 'Which?' }], resolutions: [{ name: 'A', outcome: 'needs_choice' }] }),
    r(4, { status: 'changed', changes: ['Start 1 → 2'] }),
    r(5, { status: 'unchanged', skipped: 'Skipped: the file says Sat.', warnings: ['Skipped: the file says Sat.'] }),
    r(6, { status: 'unchanged' }),
    r(7, { status: 'error', errors: [{ field: 'day', message: 'Unknown day' }] }),
    r(8, { warnings: ['Starts after midnight'], resolutions: [{ name: 'A', outcome: 'did_you_mean', suggestion: 'B' }] }),
    r(9, { status: 'error', errors: [{ field: 'artist', code: 'needs_choice', message: 'Which?' }, { field: 'day', message: 'Unknown day' }], resolutions: [{ name: 'A', outcome: 'needs_choice' }] }),
  ];
  const byKey = Object.fromEntries(groupPlanRows({ rows }).map((g) => [g.key, g.rows.map((x) => x.row)]));

  it('puts each row in one outcome group', () => {
    expect(byKey).toEqual({
      newArtists: [1, 8],
      existingArtists: [2],
      needsChoice: [3],
      changedSets: [4],
      skipped: [5],
      unchanged: [6],
      warnings: [8],
      errors: [7, 9],
    });
  });

  it('lists the groups in review order, empty ones included', () => {
    expect(groupPlanRows({ rows: [] }).map((g) => g.label)).toEqual([
      'New artists', 'Existing artists', 'Needs choice', 'Changed sets', 'Skipped', 'Unchanged', 'Warnings', 'Errors',
    ]);
  });

  it('blocks the commit on errors and problems', () => {
    const counts = { new: 0, changed: 0, unchanged: 0, error: 0, skipped: 0, newStages: 0, newDays: 0, missingFromFile: 0 };
    expect(importBlocked({ counts, problems: [] })).toBe(false);
    expect(importBlocked({ counts: { ...counts, error: 1 }, problems: [] })).toBe(true);
    expect(importBlocked({ counts, problems: ['x'] })).toBe(true);
  });
});

describe('planSummary with announced names', () => {
  it('counts announced names apart from sets', () => {
    const c = { new: 5, changed: 0, unchanged: 0, error: 0, skipped: 0, newStages: 0, newDays: 0, announced: 3 };
    expect(planSummary(c, false)).toBe('Add 2 sets. Add 3 announced names.');
    expect(planSummary({ ...c, new: 3 }, false)).toBe('Add 3 announced names.');
  });
});

describe('daysAnnouncementSummary', () => {
  const count = {
    festivalName: 'WL',
    actsWithDay: 118,
    actsTotal: 118,
    recipients: 12,
    audience: 12,
    emailRecipients: 12,
    emailCut: 0,
    emailOff: null,
  };

  it('states the split and the audience', () => {
    const summary = daysAnnouncementSummary({ ...count, actsWithDay: 1 });
    expect(summary.counts).toBe('1 of 118 acts have a day. 12 people get one alert.');
    expect(summary.warning).toMatch(/Not every act has a day/);
    expect(summary.blocked).toBeNull();
    expect(summary.emailNote).toBeNull();
  });

  it('does not warn when every act has a day', () => {
    expect(daysAnnouncementSummary(count).warning).toBeNull();
  });

  it('says why a send is refused', () => {
    expect(daysAnnouncementSummary({ ...count, reason: 'already_heard' }).blocked).toBe('Everyone who follows has already heard.');
    expect(daysAnnouncementSummary({ ...count, reason: 'no_audience' }).blocked).toBe('No one follows this festival or has joined it yet.');
    expect(daysAnnouncementSummary({ ...count, actsWithDay: 0, reason: 'no_days' }).blocked).toBe('Give acts a day before you announce days.');
    expect(daysAnnouncementSummary({ ...count, reason: 'set_times_out' }).blocked).toMatch(/Set times are already out/);
    expect(daysAnnouncementSummary({ ...count, reason: 'draft' }).blocked).toMatch(/Publish the festival/);
  });

  it('reports email off, or how many the daily limit cuts', () => {
    expect(daysAnnouncementSummary({ ...count, emailOff: 'no_postal_address' }).emailNote).toBe('Email off: no postal address.');
    expect(announcementEmailNote({ emailOff: null, emailCut: 1 })).toMatch(/^1 person get no email today/);
    expect(announcementEmailNote({ emailOff: null, emailCut: 7 })).toMatch(/^7 people get no email today/);
    expect(announcementEmailNote({ emailOff: null, emailCut: 0 })).toBeNull();
  });
});

describe('lineupAudienceSummary', () => {
  it('uses singular forms for a count of one', () => {
    expect(lineupAudienceSummary({ followers: 1, priorAttendees: 1, matchedFestivalNames: [] })).toBe(
      '1 follower gets push and email. 1 person from earlier editions gets push only.',
    );
  });

  it('uses plural forms and names the matched editions', () => {
    expect(lineupAudienceSummary({ followers: 3, priorAttendees: 0, matchedFestivalNames: ['Fest 2025', 'Fest 2024'] })).toBe(
      '3 followers get push and email. 0 people from earlier editions get push only. Matched editions: Fest 2025, Fest 2024.',
    );
  });
});

describe('LINEUP_STATUS_LABEL', () => {
  it('words every row status', () => {
    expect(LINEUP_STATUS_LABEL).toEqual({ new: 'New', changed: 'Will change', unchanged: 'Unchanged', error: 'Error' });
  });
});

describe('missingFromFileNote', () => {
  it('uses the singular for one set', () => {
    expect(missingFromFileNote(1)).toBe('1 set in this festival is not in your file. It stays as it is.');
    expect(missingFromFileNote(2)).toBe('2 sets in this festival are not in your file. They stay as they are.');
  });
});

describe('columnLetter', () => {
  it('runs A..Z then AA, AB so a wide sheet never repeats a letter', () => {
    expect([0, 25, 26, 27, 51, 52, 701, 702].map(columnLetter)).toEqual(['A', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA']);
  });
});

describe('daysAnnounceQueuedText', () => {
  it('names the recipient count', () => {
    expect(daysAnnounceQueuedText(12)).toBe('Days announcement queued for 12 people.');
    expect(daysAnnounceQueuedText(0)).toBe('Days announcement queued for 0 people.');
  });
});
