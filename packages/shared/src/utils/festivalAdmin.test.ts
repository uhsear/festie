import { describe, it, expect } from 'vitest';
import {
  sortLineup,
  filterLineup,
  pickShiftTargets,
  shiftSetTimes,
  countFestivalChanges,
  countMapChanges,
  describeVersionDifferences,
  mergeFestivalEdits,
  withLineupIds,
  submitBlockedHint,
  submitBlockers,
  type ChecklistItem,
  type EditableFestival,
  festivalRequiredErrors,
  festivalStatusLine,
  describeDeleteImpact,
  describeHeldChange,
  describeDeletedFestivals,
  heldAlertQuestion,
  heldAlertSent,
  groupIssues,
  type EditableSet,
  describeShiftResult,
} from './festivalAdmin';

const stages = [
  { id: 'a', name: 'Main' },
  { id: 'b', name: 'Bass Pod' },
];
const set = (id: string, over: Partial<EditableSet> = {}): EditableSet => ({
  id,
  artist: id,
  stageId: 'a',
  startTime: '20:00',
  endTime: '21:00',
  ...over,
});

describe('festivalRequiredErrors', () => {
  it('names each field a save needs, and counts spaces as empty', () => {
    expect(festivalRequiredErrors({ name: ' ', timeZone: null })).toEqual({
      name: 'Festival name is required.',
      location: 'Location is required.',
      timeZone: "Choose the festival's time zone.",
    });
    expect(festivalRequiredErrors({ name: 'Fest', location: 'Here', timeZone: 'UTC' })).toEqual({ name: null, location: null, timeZone: null });
  });
});

describe('sortLineup', () => {
  it('orders by stage, then start with after-midnight last, TBA last', () => {
    const sets = [
      set('tba', { startTime: 'TBA' }),
      set('late', { startTime: '01:00' }),
      set('b1', { stageId: 'b', startTime: '10:00' }),
      set('early', { startTime: '23:00' }),
    ];
    expect(sortLineup(sets, stages).map((s) => s.id)).toEqual(['early', 'late', 'tba', 'b1']);
    expect(sets[0]!.id).toBe('tba');
  });
});

describe('filterLineup', () => {
  it('matches stage names and B2B artist names', () => {
    const sets = [set('x', { artists: [{ name: 'Zed' }, { name: 'Kyle' }] }), set('y', { stageId: 'b' })];
    expect(filterLineup(sets, stages, 'kyle').map((s) => s.id)).toEqual(['x']);
    expect(filterLineup(sets, stages, ' bass ').map((s) => s.id)).toEqual(['y']);
    expect(filterLineup(sets, stages, ' ')).toBe(sets);
  });
});

describe('pickShiftTargets', () => {
  it('includes after-midnight sets when starting from 22:00', () => {
    const sets = [set('a1', { startTime: '21:00' }), set('a2', { startTime: '01:00' }), set('b1', { stageId: 'b', startTime: '23:00' })];
    expect(pickShiftTargets(sets, { stageId: 'a', fromTime: '22:00' })).toEqual(['a2']);
  });
});

describe('shiftSetTimes', () => {
  it('wraps past midnight', () => {
    const r = shiftSetTimes([set('x', { startTime: '23:45', endTime: '23:59' })], ['x'], 30);
    expect(r.sets[0]).toMatchObject({ startTime: '00:15', endTime: '00:29' });
    expect(r.crossedDayStart).toBe(1);
  });
  it('skips TBA and counts crossing 6 AM', () => {
    const r = shiftSetTimes([set('t', { startTime: 'TBA' }), set('c', { startTime: '05:45' })], ['t', 'c'], 30);
    expect(r).toMatchObject({ shifted: 1, skipped: 1, crossedDayStart: 1 });
  });
  it('rejects 0 and 721', () => {
    expect(() => shiftSetTimes([], [], 0)).toThrow(RangeError);
    expect(() => shiftSetTimes([], [], 721)).toThrow(RangeError);
  });
});

describe('countFestivalChanges', () => {
  it('counts a series-only edit as one change', () => {
    expect(countFestivalChanges({ name: 'FK' }, { name: 'FK', seriesId: 'forbidden-kingdom' }).total).toBe(1);
    expect(countFestivalChanges({ seriesId: 'a' }, { seriesId: null }).total).toBe(1);
    expect(countFestivalChanges({ name: 'FK' }, { name: 'FK', seriesId: null }).total).toBe(0);
  });

  it('counts a lineup change as one change, and an absent lineup equals an empty one', () => {
    const entry = (name: string, extra = {}) => ({ id: 'lu-1', artists: [{ name }], ...extra });
    expect(countFestivalChanges({ lineup: [] }, {}).total).toBe(0);
    expect(countFestivalChanges({ lineup: [entry('A')] }, { lineup: [entry('A')] }).total).toBe(0);
    expect(countFestivalChanges({ lineup: [entry('A')] }, { lineup: [entry('A', { tier: 2 })] }).total).toBe(1);
    expect(countFestivalChanges({ lineup: [entry('A')] }, { lineup: [entry('B'), { id: 'x', artists: [{ name: 'C' }] }] }).total).toBe(1);
  });
  it('treats empty and TBA as equal', () => {
    const f = (t: string) => ({ days: [{ sets: [set('x', { startTime: t, endTime: t })] }] });
    expect(countFestivalChanges(f(''), f('TBA')).total).toBe(0);
  });
  it('counts new, removed, edited and moved sets', () => {
    const before = {
      days: [{ sets: [set('e'), set('r'), set('m')] }, { sets: [] }],
    };
    const after = {
      days: [{ sets: [set('e', { artist: 'changed' }), set('n')] }, { sets: [set('m')] }],
    };
    const r = countFestivalChanges(before, after);
    expect(r.total).toBe(4);
    expect([...r.newSetIds]).toEqual(['n']);
    expect([...r.changedSetIds].sort()).toEqual(['e', 'm']);
  });
  it('counts the same set object as changed only when it moves to another day', () => {
    const [stays, moves] = [set('stays'), set('moves')];
    const r = countFestivalChanges(
      { days: [{ sets: [stays, moves] }, { sets: [] }] },
      { days: [{ sets: [stays] }, { sets: [moves] }] },
    );
    expect([...r.changedSetIds]).toEqual(['moves']);
    expect(r.total).toBe(1);
  });
});

describe('festivalStatusLine', () => {
  const now = Date.parse('2026-11-01T12:03:00Z');
  const updatedAt = '2026-11-01T12:00:00Z';
  it('names the editor when known', () => {
    expect(festivalStatusLine({ publishedAt: null, updatedAt, updatedByUsername: 'asir' }, now)).toEqual({
      state: 'draft',
      chip: 'Draft',
      edited: 'Edited 3m ago by asir',
    });
  });
  it('omits the name when unknown', () => {
    const r = festivalStatusLine({ publishedAt: '2026-10-01T00:00:00Z', updatedAt }, now);
    expect(r).toMatchObject({ chip: 'Published', edited: 'Edited 3m ago' });
  });
  it('gives the date after one day, with the year when it is another one', () => {
    const edited = (iso: string) => festivalStatusLine({ updatedAt: iso, updatedByUsername: 'asir' }, now).edited;
    expect(edited('2026-10-31T12:04:00Z')).toBe('Edited 23h ago by asir');
    expect(edited('2026-10-29T12:00:00Z')).toBe('Edited Oct 29 by asir');
    expect(edited('2025-12-24T12:00:00Z')).toBe('Edited Dec 24, 2025 by asir');
  });
});

describe('countMapChanges', () => {
  type MapForm = Parameters<typeof countMapChanges>[0];
  const zone = (id: string | undefined, label: string) => ({
    type: 'Feature' as const,
    geometry: { type: 'Polygon' as const, coordinates: [[[0, 0], [0, 1], [1, 1], [0, 0]]] as [number, number][][] },
    properties: { ...(id && { id }), label },
  });
  const place = (id: string, label = '') => ({
    type: 'Feature' as const,
    geometry: { type: 'Point' as const, coordinates: [1, 2] as [number, number] },
    properties: { id, amenityType: 'water' as const, label },
  });
  const zones = (...features: ReturnType<typeof zone>[]) => ({ type: 'FeatureCollection' as const, features });
  const amenities = (...features: ReturnType<typeof place>[]) => ({ type: 'FeatureCollection' as const, features });
  const siteplan = { imageUrl: 'https://x.example/p.png', corners: [[0, 0], [1, 0], [1, 1], [0, 1]] as [[number, number], [number, number], [number, number], [number, number]], opacity: 0.6 };
  const base: MapForm = {
    stages: [{ id: 'a', latitude: 1, longitude: 2 }, { id: 'b', latitude: null, longitude: null }],
    venue: { latitude: 1, longitude: 2 },
    mapConfig: { version: 1, zones: zones(zone('z1', 'Camp'), zone(undefined, 'Old')), amenities: amenities(place('w1')), siteplan, offlineBasemap: { pmtilesUrl: 'https://x.example/m.pmtiles', attribution: 'OSM' } },
  };
  const withConfig = (over: Partial<NonNullable<MapForm['mapConfig']>>): MapForm => ({ ...base, mapConfig: { ...base.mapConfig!, ...over } });

  it('is 0 when nothing changed, and when an empty list stands for none', () => {
    expect(countMapChanges(base, structuredClone(base))).toBe(0);
    const empty: MapForm = { stages: [], venue: null, mapConfig: null };
    expect(countMapChanges(empty, { ...empty, mapConfig: { version: 1, zones: zones(), amenities: amenities() } })).toBe(0);
  });

  it('counts a stage once for a new, another or no spot', () => {
    const [a, b] = base.stages as [MapForm['stages'][number], MapForm['stages'][number]];
    expect(countMapChanges(base, { ...base, stages: [{ ...a, latitude: 5, longitude: 6 }, b] })).toBe(1);
    expect(countMapChanges(base, { ...base, stages: [{ ...a, latitude: null, longitude: null }, { ...b, latitude: 5, longitude: 6 }] })).toBe(2);
  });

  it('counts each zone and place that was added, changed or removed', () => {
    expect(countMapChanges(base, withConfig({ zones: zones(zone('z1', 'VIP'), zone(undefined, 'Old'), zone('z2', 'New')) }))).toBe(2);
    expect(countMapChanges(base, withConfig({ zones: zones(zone('z1', 'Camp')) }))).toBe(1);
    expect(countMapChanges(base, withConfig({ amenities: amenities(place('w1', 'Tap'), place('w2')) }))).toBe(2);
  });

  it('keeps two zones without an id apart', () => {
    const two = withConfig({ zones: zones(zone(undefined, 'Old'), zone(undefined, 'Older')) });
    expect(countMapChanges(two, structuredClone(two))).toBe(0);
    expect(countMapChanges(two, withConfig({ zones: zones(zone(undefined, 'Older')) }))).toBe(1);
    expect(countMapChanges(two, withConfig({ zones: zones() }))).toBe(2);
  });

  it('counts the venue, the site plan, the offline map file and the credit once each', () => {
    expect(countMapChanges(base, { ...base, venue: { latitude: 9, longitude: 9 } })).toBe(1);
    expect(countMapChanges(base, withConfig({ siteplan: { ...siteplan, opacity: 0.3 } }))).toBe(1);
    expect(countMapChanges(base, withConfig({ offlineBasemap: { pmtilesUrl: 'https://x.example/m.pmtiles' } }))).toBe(1);
    expect(countMapChanges(base, withConfig({ offlineBasemap: { pmtilesUrl: 'https://x.example/n.pmtiles', attribution: 'Me' } }))).toBe(2);
  });
});

describe('describeDeleteImpact', () => {
  it('covers singular, plural, zero and null', () => {
    expect(describeDeleteImpact({ profiles: 1, crews: 1, picks: 4 })).toBe(
      '1 person joined this festival and 1 crew uses it. They lose access. You can restore it from Deleted. After 90 days it is deleted permanently, with its crews, picks and ratings.',
    );
    expect(describeDeleteImpact({ profiles: 5, crews: 2, picks: 0 })).toContain('5 people joined this festival and 2 crews use it.');
    expect(describeDeleteImpact({ profiles: 3, crews: 0, picks: 0 })).toContain('3 people joined this festival and no crews use it.');
    expect(describeDeleteImpact({ profiles: 0, crews: 0, picks: 0 })).toBe(
      'Nobody has joined this festival yet. You can restore it from Deleted. After 90 days it is deleted permanently, with its crews, picks and ratings.',
    );
    expect(describeDeleteImpact(null)).toBe(
      'People who joined this festival lose access. You can restore it from Deleted. After 90 days it is deleted permanently, with its crews, picks and ratings.',
    );
  });

  it('tells an organizer that only Festie can restore, never pointing at the admin Deleted view', () => {
    const texts = [
      describeDeleteImpact(null, 'manage'),
      describeDeleteImpact({ profiles: 0, crews: 0, picks: 0 }, 'manage'),
      describeDeleteImpact({ profiles: 2, crews: 1, picks: 0 }, 'manage'),
    ];
    for (const t of texts) {
      expect(t).toContain('Festie can restore it if you ask. Contact support.');
      expect(t).toContain('After 90 days it is deleted permanently');
      expect(t).not.toContain('Archived');
      expect(t).not.toContain('from Deleted');
    }
  });
});

describe('describeHeldChange', () => {
  const slot = (startTime: string | null) => ({ dayLabel: 'Saturday', startTime, stageName: 'Main' });
  it('names a move, a removal and a cancelled act', () => {
    expect(describeHeldChange({ kind: 'moved', artist: 'Kai', before: slot('20:00'), after: slot('21:30') })).toBe(
      'Kai: Saturday, 8:00 PM, Main to Saturday, 9:30 PM, Main',
    );
    expect(describeHeldChange({ kind: 'moved', artist: 'Kai', before: slot(null), after: slot('21:30') })).toContain('Time TBA');
    expect(describeHeldChange({ kind: 'removed', artist: 'Dim', before: null, after: null })).toBe('Dim: removed');
    expect(describeHeldChange({ kind: 'entry_cancelled', artist: 'Zed', before: null, after: null })).toBe('Zed: cancelled');
  });
});

describe('held alert words', () => {
  it('promises one alert, then counts the people and the changes it told them about', () => {
    expect(heldAlertQuestion(41, 3)).toBe('41 people get one alert about 3 changes. Pressing it twice sends nothing more.');
    expect(heldAlertQuestion(1, 1)).toBe('1 person gets one alert about 1 change. Pressing it twice sends nothing more.');
    expect(heldAlertSent(1, 2)).toBe('Told 1 person about 2 changes.');
    expect(heldAlertSent(0, 1)).toBe('Told 0 people about 1 change.');
  });
});

describe('describeDeletedFestivals', () => {
  it('names the festival and whom to ask, and says nothing when none was deleted', () => {
    expect(describeDeletedFestivals([])).toBeNull();
    expect(describeDeletedFestivals([{ name: 'Gone Fest', deleted: false }])).toBeNull();
    const one = describeDeletedFestivals([{ name: 'Gone Fest', deleted: true }, { name: 'Here Fest', deleted: false }]);
    expect(one?.title).toBe('Gone Fest was deleted');
    expect(one?.message).toBe(
      'Festie can restore a deleted festival if you ask. Write to support@festie.us. After 90 days it is deleted permanently, with its crews, picks and ratings.',
    );
    expect(describeDeletedFestivals([{ name: 'A', deleted: true }, { name: 'B', deleted: true }])?.title).toBe('Your festivals were deleted');
  });
});

describe('groupIssues', () => {
  it('puts an overlap message under both set keys', () => {
    const g = groupIssues([
      { code: 'stage_overlap', message: 'overlap', target: { kind: 'set', setId: 'late', relatedSetId: 'early', field: 'startTime' } },
    ]);
    expect(g.get('set:late')).toEqual(['overlap']);
    expect(g.get('set:early')).toEqual(['overlap']);
  });
});

describe('describeVersionDifferences', () => {
  const base = { name: 'Fest', location: 'Orlando', timeZone: 'America/New_York', stages: [{ id: 'a', name: 'Main' }], days: [{ label: 'Fri', date: '2027-06-04', sets: [set('s1')] }] };

  it('is empty when both copies match', () => {
    expect(describeVersionDifferences(base, { ...base })).toEqual([]);
  });

  it('names each field and count that differs, theirs first', () => {
    const mine = { ...base, name: 'Fest 2', stages: [...base.stages, { id: 'b', name: 'Pod' }], days: [{ ...base.days[0]!, sets: [set('s1'), set('s2')] }] };
    expect(describeVersionDifferences(base, mine)).toEqual([
      'Name: theirs "Fest", yours "Fest 2".',
      'Stages: theirs 1, yours 2.',
      'Sets: theirs 1, yours 2.',
    ]);
  });

  it('still reports a change that keeps every count the same', () => {
    const mine = { ...base, days: [{ ...base.days[0]!, sets: [set('s1', { artist: 'Renamed' })] }] };
    expect(describeVersionDifferences(base, mine)).toEqual(['"s1" (Fri, Main), artist: theirs "s1", yours "Renamed".']);
  });

  it('lists set changes next to a name change, and swapped sets by name', () => {
    const mine = { ...base, name: 'Fest 2', days: [{ ...base.days[0]!, sets: [set('s1', { startTime: '20:30' })] }] };
    expect(describeVersionDifferences(base, mine)).toEqual([
      'Name: theirs "Fest", yours "Fest 2".',
      '"s1" (Fri, Main), start: theirs "8:00 PM", yours "8:30 PM".',
    ]);
    expect(describeVersionDifferences(base, { ...base, days: [{ ...base.days[0]!, sets: [set('s2')] }] })).toEqual([
      '"s2" (Fri, Main) is only in your version.',
      '"s1" (Fri, Main) is only in their version.',
    ]);
  });

  it('names five changed sets, then counts the rest', () => {
    const many = (artist: string) => ({ ...base, days: [{ ...base.days[0]!, sets: Array.from({ length: 8 }, (_, i) => set(`s${i}`, { artist: `${artist} ${i}` })) }] });
    const lines = describeVersionDifferences(many('Old'), many('New'));
    expect(lines).toHaveLength(6);
    expect(lines[5]).toBe('And 3 more differences.');
  });
});

describe('mergeFestivalEdits', () => {
  // The web form numbers the days on each load, so an id says nothing across two loads.
  const day = (id: string, label: string, date: string, sets: EditableSet[]) => ({ id, label, date, sets });
  const base = {
    name: 'Fest',
    location: 'Orlando',
    updatedAt: 'v1',
    stages: [{ id: 'a', name: 'Main', color: '#111' }, { id: 'b', name: 'Pod', color: '#222' }],
    days: [day('day-0', 'Fri', '2027-06-04', [set('s1'), set('s2')]), day('day-1', 'Sat', '2027-06-05', [set('s3')])],
    lineup: [{ id: 'l1', artists: [{ name: 'Kai' }] }],
  };
  type Form = Omit<typeof base, 'lineup'> & EditableFestival;
  const merge = (mine: Partial<Form>, theirs: Partial<Form>) =>
    mergeFestivalEdits<Form>(base, { ...base, ...mine }, { ...base, updatedAt: 'v2', ...theirs });
  const setIds = (f: Form) => f.days.map((d) => d.sets.map((s) => s.id));

  it('keeps what a teammate renamed, added and removed, and applies only the edits of this form', () => {
    const { form, conflicts } = merge(
      {
        location: 'Tampa',
        stages: [{ id: 'a', name: 'Main', color: '#999' }, base.stages[1]!, { id: 'mine', name: 'Mine', color: '#333' }],
        days: [day('day-0', 'Fri', '2027-06-04', [set('s1', { startTime: '19:00' })]), base.days[1]!],
      },
      {
        name: 'Fest 27',
        stages: [{ id: 'a', name: 'Main 2', color: '#111' }, base.stages[1]!, { id: 'theirs', name: 'Theirs', color: '#444' }],
        days: [day('day-0', 'Friday', '2027-06-04', [set('s1', { artist: 'Renamed' }), set('s2'), set('s4')]), day('day-1', 'Sat', '2027-06-05', [])],
      },
    );
    expect(form).toMatchObject({ name: 'Fest 27', location: 'Tampa', updatedAt: 'v2' });
    expect(form.stages).toEqual([
      { id: 'a', name: 'Main 2', color: '#999' },
      base.stages[1],
      { id: 'theirs', name: 'Theirs', color: '#444' },
      { id: 'mine', name: 'Mine', color: '#333' },
    ]);
    expect(form.days.map((d) => d.label)).toEqual(['Friday', 'Sat']);
    expect(setIds(form)).toEqual([['s1', 's4'], []]);
    expect(form.days[0]!.sets[0]).toEqual(set('s1', { artist: 'Renamed', startTime: '19:00' }));
    expect(conflicts).toEqual([]);
  });

  it('names each value both sides changed, and puts the edit of this form there', () => {
    const { form, conflicts } = merge({ location: 'Tampa' }, { location: 'Miami' });
    expect(form.location).toBe('Tampa');
    expect(conflicts).toEqual(['Location: theirs "Miami", yours "Tampa".']);
    expect(merge({ location: 'Tampa' }, { location: 'Tampa' }).conflicts).toEqual([]);
  });

  it('reports an edit to a stage the teammate removed', () => {
    const { form, conflicts } = merge(
      { stages: [base.stages[0]!, { id: 'b', name: 'Pod 2', color: '#222' }] },
      { stages: [base.stages[0]!] },
    );
    expect(form.stages.map((s) => s.name)).toEqual(['Main', 'Pod 2']);
    expect(conflicts).toEqual(['Stages: theirs 1, yours 2.']);
  });

  it('follows a day by its date when the other side removed an earlier one', () => {
    const theirs = { days: [day('day-0', 'Sat', '2027-06-05', [set('s3')])] };
    const { form, conflicts } = merge({ days: [base.days[0]!, day('day-1', 'Saturday', '2027-06-05', [set('s3', { endTime: '22:00' })])] }, theirs);
    expect(form.days).toEqual([day('day-0', 'Saturday', '2027-06-05', [set('s3', { endTime: '22:00' })])]);
    expect(conflicts).toEqual([]);
    const other = merge({ days: [base.days[1]!] }, { days: [base.days[0]!, day('day-1', 'Saturday', '2027-06-05', [set('s3'), set('s5')])] });
    expect(other.form.days).toEqual([day('day-1', 'Saturday', '2027-06-05', [set('s3'), set('s5')])]);
  });

  it('keeps the day of a set that one side added while the other side removed that day', () => {
    const { form } = merge({ days: [base.days[0]!] }, { days: [base.days[0]!, day('day-1', 'Sat', '2027-06-05', [set('s3'), set('s5')])] });
    expect(setIds(form)).toEqual([['s1', 's2'], ['s5']]);
    expect(new Set(form.days.map((d) => d.id)).size).toBe(2);
  });

  describe('when the dates moved', () => {
    const DATES = ['2027-06-04', '2027-06-05', '2027-06-06', '2027-06-07'];
    // Three days from DATES[from]; an empty name is a day without sets.
    const days = (from: number, sets: string[][]) =>
      sets.map((ids, i) => day(`day-${i}`, `Day ${i + 1}`, DATES[from + i]!, ids.map((id) => set(id))));
    const run = (before: string[][], mine: ReturnType<typeof days>, theirs: ReturnType<typeof days>) => {
      const old = { ...base, days: days(0, before) };
      const { form, conflicts } = mergeFestivalEdits<Form>(old, { ...old, days: mine }, { ...old, days: theirs });
      return { days: form.days.map((d) => [d.date, d.sets.map((s) => s.id)]), conflicts };
    };
    const full = [['s1'], ['s2'], ['s3']];
    const withNew = [['s1', 'new'], ['s2'], ['s3']];

    it.each([
      ['every day has sets', full],
      ['only the first day has sets', [['s1'], [], []]],
      ['no day has sets', [[], [], []]],
    ])('follows a teammate who moved all dates, when %s', (_, before) => {
      const mine = [[...before[0]!, 'new'], before[1]!, before[2]!];
      expect(run(before, days(0, mine), days(1, before))).toEqual({ days: mine.map((ids, i) => [DATES[i + 1], ids]), conflicts: [] });
    });

    it('keeps one day per date when both sides made the same move', () => {
      expect(run(full, days(1, withNew), days(1, full))).toEqual({ days: withNew.map((ids, i) => [DATES[i + 1], ids]), conflicts: [] });
    });

    it('follows a move that also removed the last day', () => {
      expect(run(full, days(0, withNew), days(1, full.slice(0, 2)))).toEqual({
        days: [[DATES[1], ['s1', 'new']], [DATES[2], ['s2']]],
        conflicts: [],
      });
    });

    it('stays with the date when a teammate only moved a set to another day', () => {
      const before = [['s1'], [], []];
      expect(run(before, days(0, [['s1', 'new'], [], []]), days(0, [[], ['s1'], []])).days).toEqual([
        [DATES[0], ['new']],
        [DATES[1], ['s1']],
        [DATES[2], []],
      ]);
    });
  });

  it('keeps one entry for an act both sides added when this form gave it an id', () => {
    const mine = withLineupIds({ lineup: [...base.lineup, { artists: [{ name: 'Mira' }] }] }, base.lineup);
    expect(mine.lineup[1]).toHaveProperty('id', expect.stringMatching(/^[\w-]{1,100}$/));
    const { form } = merge(mine, { lineup: [...base.lineup, { id: 'l2', artists: [{ name: 'mira' }] }] });
    expect(form.lineup?.map((e) => e.id)).toEqual(['l1', 'l2']);
  });

  it('gives a name that was removed and added again its saved id, and leaves a list without new names alone', () => {
    expect(withLineupIds({ lineup: [{ artists: [{ name: 'kai' }] }] }, base.lineup).lineup).toEqual([{ id: 'l1', artists: [{ name: 'kai' }] }]);
    expect(withLineupIds(base, base.lineup)).toBe(base);
  });

  it('merges the announced names, and one act added on both sides stays one entry', () => {
    const { form, conflicts } = merge(
      { lineup: [...base.lineup, { artists: [{ name: 'Mira' }] }, { artists: [{ name: 'Zed' }] }] },
      { lineup: [{ id: 'l1', artists: [{ name: 'Kai' }], tier: 1 }, { id: 'l2', artists: [{ name: 'mira' }] }] },
    );
    expect(form.lineup?.map((e) => [e.id, e.artists[0]!.name, e.tier])).toEqual([['l1', 'Kai', 1], ['l2', 'Mira', undefined], [undefined, 'Zed', undefined]]);
    expect(conflicts).toEqual(['The announced names differ.']);
    expect(merge({ location: 'Tampa' }, { lineup: [] }).form.lineup).toEqual([]);
  });

  it('writes B2B names with a new separator and keeps an artist the teammate changed', () => {
    const b2b = (names: string[], separator: string) => set('s1', { artist: names.join(` ${separator} `), artists: names.map((name) => ({ name })) });
    const days = (s: EditableSet) => [day('day-0', 'Fri', '2027-06-04', [s])];
    const { form, conflicts } = mergeFestivalEdits<EditableFestival>(
      { b2bSeparator: 'b2b', days: days(b2b(['A', 'B'], 'b2b')) },
      { b2bSeparator: 'vs', days: days(b2b(['A', 'B'], 'vs')) },
      { b2bSeparator: 'b2b', days: days(b2b(['A', 'C'], 'b2b')) },
    );
    expect(form.days![0]!.sets![0]).toEqual(b2b(['A', 'C'], 'vs'));
    expect(conflicts).toEqual([]);
  });

  it('gives clashes a key that also changes with a value the short list leaves out', () => {
    const many = (artist: string, last = artist) => [
      day('day-0', 'Fri', '2027-06-04', Array.from({ length: 8 }, (_, i) => set(`s${i}`, { artist: `${i === 7 ? last : artist} ${i}` }))),
    ];
    const old = { ...base, days: many('Old') };
    const over = (theirs: Partial<Form>) => mergeFestivalEdits<Form>(old, { ...old, days: many('Mine') }, { ...old, ...theirs });
    const shown = over({ days: many('Theirs') });
    const typed = over({ days: many('Theirs', 'Typed') });
    expect(typed.conflicts).toEqual(shown.conflicts);
    expect(typed.clashKey).not.toBe(shown.clashKey);
    // An edit that nothing replaces is no new clash.
    expect(over({ days: many('Theirs'), location: 'Tampa' }).clashKey).toBe(shown.clashKey);
  });

  it('gives the announced names a key by name, because their line names none', () => {
    const names = (name: string) => ({ lineup: [{ id: 'l1', artists: [{ name }] }] });
    const [a, b] = [merge(names('Mine'), names('Theirs')), merge(names('Mine'), names('Typed'))];
    expect(a.conflicts).toEqual(['The announced names differ.']);
    expect(b.conflicts).toEqual(a.conflicts);
    expect(b.clashKey).not.toBe(a.clashKey);
  });
});

describe('submitBlockers', () => {
  const item = (key: ChecklistItem['key'], status: ChecklistItem['status'] = 'todo'): ChecklistItem => ({ key, status, label: key });
  const list = [item('stages', 'done'), item('days'), item('sets'), item('pins', 'warn')];
  const keys = (saved?: Pick<EditableFestival, 'days' | 'lineup'>) => submitBlockers(list, saved).map((i) => i.key);
  const names = [{ artists: [{ name: 'Kai' }] }];

  it('follows the server: the sets item waits only while there are no days and at least one name', () => {
    expect(keys({ days: [], lineup: names })).toEqual([]);
    expect(keys({ days: [], lineup: [] })).toEqual(['sets']);
    expect(keys({ days: [{ label: 'Fri' }], lineup: names })).toEqual(['sets']);
    expect(keys()).toEqual([]);
  });

  it('names the missing thing when it is the only one', () => {
    expect(submitBlockedHint([item('sets')], { days: [] })).toBe('Add the announced names or sets first.');
    expect(submitBlockedHint([item('sets')], { days: [{ label: 'Fri' }] })).toBe('Add at least one set to every day first.');
    expect(submitBlockedHint([item('sets'), item('stages')], { days: [] })).toBe('Finish the open items first.');
  });
});

describe('describeShiftResult', () => {
  it('uses the singular for one set', () => {
    expect(describeShiftResult({ shifted: 1, skipped: 0, crossedDayStart: 0 }, 15)).toBe('Shifted 1 set by +15 min.');
    expect(describeShiftResult({ shifted: 3, skipped: 0, crossedDayStart: 0 }, -10)).toBe('Shifted 3 sets by -10 min.');
  });
});
