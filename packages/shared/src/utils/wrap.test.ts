import { describe, expect, it } from 'vitest';
import type { WrapCard, WrapCaughtSet, WrapFestival, WrapPlannedSet, WrapRatedSet, WrapResponse } from '../types/wrap';
import { artistOf, buildWrapCards, historyFacts, sortRatingsForWrap, isWrapUnlocked, isWrapUpcoming, selectSetsToRate, summarizePlan, wrapByline, wrapHandle, wrapPosterKicker } from './wrap';

const festival: WrapFestival = {
  id: 'f1',
  name: 'Test Fest',
  timeZone: 'America/Los_Angeles',
  days: [
    { date: '2026-04-24', label: 'Friday' },
    { date: '2026-04-25', label: null },
    { date: '2026-04-26', label: null },
  ],
};

function planned(over: Partial<WrapPlannedSet> & { setId: string }): WrapPlannedSet {
  return {
    artist: over.setId.toUpperCase(),
    stageId: 'st1',
    stageName: 'Main',
    dayIndex: 0,
    startTime: '20:00',
    endTime: '21:00',
    priority: 'want-to-see',
    rating: null,
    note: null,
    crewAlso: null,
    caught: null,
    ...over,
  };
}

function rated(over: Partial<WrapRatedSet> & { setId: string; rating: number }): WrapRatedSet {
  return {
    note: null,
    artist: over.setId.toUpperCase(),
    stageId: 'st1',
    stageName: 'Main',
    dayIndex: 0,
    startTime: '20:00',
    endTime: '21:00',
    ...over,
  };
}

function wrap(over: Partial<WrapResponse> = {}): WrapResponse {
  return {
    stats: { totalRated: 0, avgRating: null, stagesVisited: 0, daysAttended: 0, totalHours: 0 },
    topSets: [],
    allRatings: [],
    festival,
    planned: [],
    crew: null,
    ...over,
  };
}

describe('summarizePlan', () => {
  it('counts sets, must-sees, stages and days', () => {
    const s = summarizePlan([
      planned({ setId: 'a', priority: 'must' }),
      planned({ setId: 'b', stageId: 'st2', dayIndex: 1 }),
    ]);
    expect(s).toMatchObject({ planned: 2, mustSees: 1, stages: 2, days: 2, hours: 2 });
  });

  it('counts a set past midnight as positive hours', () => {
    expect(summarizePlan([planned({ setId: 'a', startTime: '23:00', endTime: '01:00' })]).hours).toBe(2);
  });

  it('counts a zero-length set as 0 hours', () => {
    expect(summarizePlan([planned({ setId: 'a', startTime: '20:00', endTime: '20:00' })]).hours).toBe(0);
  });

  it('counts hours and stages over seen sets once any set is marked', () => {
    const s = summarizePlan([
      planned({ setId: 'a', caught: true }),
      planned({ setId: 'b', stageId: 'st2', caught: false }),
      planned({ setId: 'c', stageId: 'st3' }),
    ]);
    expect(s).toMatchObject({ planned: 3, stages: 1, hours: 1 });
  });

  it('falls back to every pick when no set is marked', () => {
    const s = summarizePlan([planned({ setId: 'a' }), planned({ setId: 'b', stageId: 'st2' })]);
    expect(s).toMatchObject({ stages: 2, hours: 2 });
  });

  it('detects clashes among picks', () => {
    const s = summarizePlan([
      planned({ setId: 'a', startTime: '20:00', endTime: '21:00' }),
      planned({ setId: 'b', startTime: '20:30', endTime: '21:30' }),
    ]);
    expect(s.clashes).toHaveLength(1);
  });
});

describe('buildWrapCards', () => {
  it('gives every card a short dominant value and a time on timed rows', () => {
    const cards = buildWrapCards(wrap({ planned: [planned({ setId: 'a', priority: 'must', startTime: '21:30' })] }));
    expect(cards.map((c) => c.dominant)).toEqual([
      { value: '1', label: 'set planned' },
      { value: '23.5', label: 'hours of music' },
    ]);
    expect(cards[0]!.rows![0]!.time).toBe('9:30 PM');
    for (const c of cards) expect(c.dominant!.value.length).toBeLessThanOrEqual(4);
  });

  it('gives the memory card an opening quote mark as its dominant value', () => {
    const r = rated({ setId: 'a', rating: 5, note: 'wow' });
    const memory = buildWrapCards(wrap({ allRatings: [r], topSets: [r] })).find((c) => c.kind === 'memory')!;
    expect(memory.dominant).toEqual({ value: '“', label: 'a moment to remember' });
  });

  it('rounds the hours value to a whole number from 100 hours', () => {
    const r = rated({ setId: 'a', rating: 5 });
    const hoursOf = (totalHours: number) =>
      buildWrapCards(wrap({ topSets: [r], stats: { totalRated: 1, avgRating: 5, stagesVisited: 1, daysAttended: 1, totalHours } })).find((c) => c.kind === 'summary')!.dominant!.value;
    expect(hoursOf(99.5)).toBe('99.5');
    expect(hoursOf(123.5)).toBe('124');
  });

  it('puts the stage colour on a row, and leaves it off when the stage is unknown or the colour is not a hex', () => {
    const w = wrap({ planned: [planned({ setId: 'a', priority: 'must' }), planned({ setId: 'b', priority: 'must', stageId: 'st2' }), planned({ setId: 'c', priority: 'must', stageId: 'st3' })] });
    const rows = buildWrapCards(w, [{ id: 'st1', color: '#ff00aa' }, { id: 'st3', color: 'red; x' }]).find((c) => c.kind === 'plan')!.rows!;
    expect(rows.map((r) => r.stageColor)).toEqual(['#ff00aa', undefined, undefined]);
  });

  it('puts the stage colour on the summary rows too, rated or planned', () => {
    const colours = [{ id: 'st1', color: '#ff00aa' }];
    const summaryRow = (w: WrapResponse) => buildWrapCards(w, colours).find((c) => c.kind === 'summary')!.rows![0]!.stageColor;
    expect(summaryRow(wrap({ topSets: [rated({ setId: 'a', rating: 5 })] }))).toBe('#ff00aa');
    expect(summaryRow(wrap({ planned: [planned({ setId: 'a', priority: 'must' })] }))).toBe('#ff00aa');
  });

  it('names the picture in plain words and leaves the card kicker alone', () => {
    expect(['top', 'crew', 'plan', 'clash', 'memory', 'summary'].map((k) => wrapPosterKicker(k as WrapCard['kind']))).toEqual([
      'My top sets', 'My crew', 'My festival', 'My festival', 'My festival', 'My festival',
    ]);
  });

  it('words the shared card like the page and keeps 0.0 hours off the poster', () => {
    const noTimes = wrap({
      stats: { totalRated: 2, avgRating: 5, stagesVisited: 0, daysAttended: 0, totalHours: 0 },
      allRatings: [rated({ setId: 'r1', rating: 5 }), rated({ setId: 'r2', rating: 4 })],
      topSets: [rated({ setId: 'r1', rating: 5 })],
    });
    const summary = buildWrapCards(noTimes).find((c) => c.kind === 'summary')!;
    expect(summary.kicker).toBe('FESTIVAL WRAP');
    expect(summary.headline).toBe('Your festival in numbers');
    expect(summary.dominant).toEqual({ value: '2', label: 'sets rated' });
    const oneHour = buildWrapCards(wrap({ planned: [planned({ setId: 'a' })] })).find((c) => c.kind === 'summary')!;
    expect(oneHour.dominant).toEqual({ value: '1', label: 'hour of music' });
  });

  it('returns [] when nothing is planned or rated', () => {
    expect(buildWrapCards(wrap())).toEqual([]);
  });

  it('builds a plan card and a summary card from picks alone, in order', () => {
    const cards = buildWrapCards(wrap({ planned: [planned({ setId: 'a', priority: 'must' })] }));
    expect(cards.map((c) => c.kind)).toEqual(['plan', 'summary']);
    expect(cards[0]).toMatchObject({
      kicker: 'YOUR PLAN',
      headline: '1 set planned',
      sub: '1 must-see · 1 day · 1 stage',
      rows: [{ primary: 'A', secondary: 'Fri · Main' }],
    });
    expect(cards[1]!.headline).toBe('1 hour of music');
    expect(cards[1]!.stats).toEqual([
      { label: 'Planned', value: '1' },
      { label: 'Rated', value: '0' },
      { label: 'Stage', value: '1' },
      { label: 'Day', value: '1' },
    ]);
  });

  it('counts summary hours and stages over seen sets once any set is marked, keeping the plan card on every pick', () => {
    const cards = buildWrapCards(
      wrap({
        planned: [
          planned({ setId: 'a', caught: true, startTime: '20:00', endTime: '22:00' }),
          planned({ setId: 'b', stageId: 'st2', caught: false }),
        ],
      }),
    );
    expect(cards[0]!.sub).toBe('0 must-sees · 1 day · 2 stages');
    const summary = cards.find((c) => c.kind === 'summary')!;
    expect(summary.headline).toBe('2 hours of music');
    expect(summary.stats).toContainEqual({ label: 'Stage', value: '1' });
  });

  it('counts summary days over seen sets once any set is marked, keeping the plan card on every day', () => {
    const daysOf = (caught: Array<boolean | null>) => {
      const cards = buildWrapCards(wrap({ planned: caught.map((c, i) => planned({ setId: `s${i}`, dayIndex: i, caught: c })) }));
      expect(cards[0]!.sub).toContain(' 3 days ');
      return cards.find((c) => c.kind === 'summary')!.stats!.at(-1);
    };
    expect(daysOf([true, false, null])).toEqual({ label: 'Day', value: '1' });
    expect(daysOf([false, false, false])).toEqual({ label: 'Days', value: '0' });
    expect(daysOf([null, null, null])).toEqual({ label: 'Days', value: '3' });
  });

  it('lists an after-midnight set last in its night, on every card built from picks', () => {
    const night = [
      planned({ setId: 'closer', priority: 'must', startTime: '00:30', endTime: '01:30', crewAlso: 1 }),
      planned({ setId: 'opener', priority: 'must', startTime: '14:00', endTime: '15:00', crewAlso: 1 }),
      planned({ setId: 'next', priority: 'must', dayIndex: 1, startTime: '13:00', endTime: '14:00', crewAlso: 1 }),
    ];
    const cards = buildWrapCards(wrap({ planned: night, crew: { id: 'c1', name: 'Squad', memberCount: 2, photoAlbumUrl: null } }));
    for (const kind of ['plan', 'crew', 'summary']) {
      expect(cards.find((c) => c.kind === kind)!.rows!.map((r) => r.primary)).toEqual(['OPENER', 'CLOSER', 'NEXT']);
    }
  });

  it('names the day on every row when the festival has more than one', () => {
    const picks = [
      planned({ setId: 'a', priority: 'must', crewAlso: 1 }),
      planned({ setId: 'b', priority: 'must', dayIndex: 1, crewAlso: 1 }),
    ];
    const top = [rated({ setId: 'a', rating: 5 }), rated({ setId: 'b', rating: 4, dayIndex: 1 })];
    const crew = { id: 'c1', name: 'Squad', memberCount: 2, photoAlbumUrl: null };
    const twoDays = { ...festival, days: festival.days.slice(0, 2) };
    const places = (over: Partial<WrapResponse>) =>
      buildWrapCards(wrap({ festival: twoDays, crew, ...over })).flatMap((c) => (c.rows ? [[c.kind, ...c.rows.map((r) => r.secondary)]] : []));
    expect(places({ planned: picks })).toEqual([
      ['plan', 'Fri · Main', 'Sat · Main'],
      ['crew', 'Fri · Main', 'Sat · Main'],
      ['summary', 'Fri · Main', 'Sat · Main'],
    ]);
    expect(places({ topSets: top, allRatings: top })).toEqual([
      ['top', 'Fri · Main', 'Sat · Main'],
      ['summary', 'Fri · Main', 'Sat · Main'],
    ]);
  });

  it('leaves the day off a row at a one-day festival, and when the day is unknown', () => {
    const secondary = (days: WrapFestival['days'], dayIndex: number | null) =>
      buildWrapCards(wrap({ festival: { ...festival, days }, planned: [planned({ setId: 'a', priority: 'must', dayIndex })] }))[0]!.rows![0]!.secondary;
    expect(secondary(festival.days.slice(0, 1), 0)).toBe('Main');
    expect(secondary(festival.days, null)).toBe('Main');
    expect(secondary(festival.days, 9)).toBe('Main');
    // 2026-12-24 is a Thursday: a wrong weekday label is corrected, as on the day tabs.
    expect(secondary([{ date: '2026-12-24', label: 'Friday' }, { date: '2026-12-25', label: 'Saturday' }], 0)).toBe('Thu · Main');
  });

  it('uses plural forms and limits plan rows to 5 must-sees by day then start', () => {
    const sets = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) =>
      planned({ setId: id, priority: 'must', dayIndex: 1 - (i % 2), startTime: `1${i}:00`, endTime: `1${i}:30` }),
    );
    const card = buildWrapCards(wrap({ planned: sets }))[0]!;
    expect(card.headline).toBe('6 sets planned');
    expect(card.sub).toBe('6 must-sees · 2 days · 1 stage');
    expect(card.rows).toHaveLength(5);
    expect(card.rows![0]!.primary).toBe('B');
  });

  it('builds the top card with the lead artist and rated count', () => {
    const top = [rated({ setId: 'x', rating: 5 }), rated({ setId: 'y', rating: 4, stageName: null })];
    const cards = buildWrapCards(
      wrap({
        topSets: top,
        allRatings: top,
        stats: { totalRated: 3, avgRating: 4, stagesVisited: 1, daysAttended: 1, totalHours: 3 },
      }),
    );
    expect(cards.map((c) => c.kind)).toEqual(['top', 'summary']);
    expect(cards[0]).toMatchObject({ kicker: 'YOUR TOP SETS', headline: 'X', sub: '#1 of 3 sets you rated' });
    expect(cards[0]!.rows![1]).toEqual({ primary: 'Y', secondary: 'Fri', rating: 4, time: '8:00 PM' });
    expect(cards[1]!.headline).toBe('3 hours of music');
    expect(cards[1]!.rows).toHaveLength(2);
  });

  it('names no number 1 when the top rating is shared, and counts every set that has it', () => {
    const all = [5, 5, 5, 5, 5, 5, 4].map((rating, i) => rated({ setId: `s${i}`, rating }));
    const stats = { totalRated: 7, avgRating: 4.9, stagesVisited: 1, daysAttended: 1, totalHours: 7 };
    const card = buildWrapCards(wrap({ topSets: all.slice(0, 5), allRatings: all, stats }))[0]!;
    expect(card).toMatchObject({ kind: 'top', headline: 'sets rated Fire', dominant: { value: '6', label: 'sets rated Fire' } });
    expect(card.sub).toBeUndefined();
    expect(card.rows).toHaveLength(5);
  });

  it('uses the singular for one rated set and "Unknown artist" for a missing artist', () => {
    const top = [rated({ setId: 'x', rating: 5, artist: null })];
    const card = buildWrapCards(
      wrap({
        topSets: top,
        allRatings: top,
        stats: { totalRated: 1, avgRating: 5, stagesVisited: 1, daysAttended: 1, totalHours: 1 },
      }),
    )[0]!;
    expect(card.headline).toBe('Unknown artist');
    expect(card.sub).toBe('#1 of 1 set you rated');
  });

  it('builds the clash card and picks the hard clash as hardest', () => {
    const cards = buildWrapCards(
      wrap({
        planned: [
          planned({ setId: 'a', startTime: '20:00', endTime: '22:00' }),
          planned({ setId: 'b', startTime: '20:00', endTime: '22:00' }),
          planned({ setId: 'c', priority: 'must', startTime: '21:30', endTime: '22:30' }),
          planned({ setId: 'd', priority: 'must', startTime: '22:15', endTime: '23:00' }),
        ],
      }),
    );
    const clash = cards.find((c) => c.kind === 'clash')!;
    expect(clash.kicker).toBe('CLASHES SURVIVED');
    expect(clash.headline).toBe('You survived 4 clashes');
    expect(clash.sub).toBe('Hardest call: C vs D');
  });

  it('uses the longest overlap when no clash is hard, and singular "clash"', () => {
    const clash = buildWrapCards(
      wrap({
        planned: [
          planned({ setId: 'a', startTime: '20:00', endTime: '21:00' }),
          planned({ setId: 'b', startTime: '20:30', endTime: '21:30' }),
        ],
      }),
    ).find((c) => c.kind === 'clash')!;
    expect(clash.headline).toBe('You survived 1 clash');
    expect(clash.sub).toBe('Hardest call: A vs B');
  });

  it('omits the crew card when crew is null and builds it when a crewmate agrees', () => {
    const sets = [
      planned({ setId: 'a', crewAlso: 1 }),
      planned({ setId: 'b', crewAlso: 3, startTime: '22:00', endTime: '23:00' }),
      planned({ setId: 'c', crewAlso: 0, startTime: '23:00', endTime: '23:30' }),
    ];
    expect(buildWrapCards(wrap({ planned: sets })).some((c) => c.kind === 'crew')).toBe(false);
    const crew = { id: 'c1', name: 'Squad', memberCount: 5, photoAlbumUrl: null };
    const card = buildWrapCards(wrap({ planned: sets, crew })).find((c) => c.kind === 'crew')!;
    expect(card.kicker).toBe('YOUR CREW');
    expect(card.headline).toBe('Squad agreed on 2 sets');
    expect(card.rows).toEqual([
      { primary: 'B', secondary: 'Fri · Main', badge: '4 of 5', time: '10:00 PM' },
      { primary: 'A', secondary: 'Fri · Main', badge: '2 of 5', time: '8:00 PM' },
    ]);
  });

  it('omits the crew card when no set has a crewmate', () => {
    const crew = { id: 'c1', name: 'Squad', memberCount: 5, photoAlbumUrl: null };
    const cards = buildWrapCards(wrap({ planned: [planned({ setId: 'a', crewAlso: 0 })], crew }));
    expect(cards.some((c) => c.kind === 'crew')).toBe(false);
  });

  it('builds the memory card from the highest rating, then the latest day', () => {
    const all = [
      rated({ setId: 'a', rating: 4, note: 'low', dayIndex: 2 }),
      rated({ setId: 'b', rating: 5, note: 'early', dayIndex: 0 }),
      rated({ setId: 'c', rating: 5, note: 'late', dayIndex: 1, stageName: 'Dome' }),
      rated({ setId: 'd', rating: 5, note: '   ', dayIndex: 2 }),
    ];
    const memory = buildWrapCards(wrap({ allRatings: all, topSets: [all[0]!] })).find((c) => c.kind === 'memory')!;
    expect(memory.kicker).toBe('A MOMENT TO REMEMBER');
    expect(memory.headline).toBe('C');
    expect(memory.quote).toEqual({ text: 'late', by: 'C · Dome' });
  });

  it('orders cards plan, top, clash, crew, memory, summary', () => {
    const r = rated({ setId: 'a', rating: 5, note: 'wow' });
    const cards = buildWrapCards(
      wrap({
        planned: [
          planned({ setId: 'a', crewAlso: 1, startTime: '20:00', endTime: '21:00' }),
          planned({ setId: 'b', startTime: '20:30', endTime: '21:30' }),
        ],
        topSets: [r],
        allRatings: [r],
        crew: { id: 'c', name: 'Squad', memberCount: 2, photoAlbumUrl: null },
        stats: { totalRated: 1, avgRating: 5, stagesVisited: 1, daysAttended: 1, totalHours: 1 },
      }),
    );
    expect(cards.map((c) => c.kind)).toEqual(['plan', 'top', 'clash', 'crew', 'memory', 'summary']);
  });
});

describe('the folds of the share picture', () => {
  const days = (n: number, first = 23) => Array.from({ length: n }, (_, i) => ({ date: `2027-01-${first + i}`, label: null }));
  const on = (count: number, dayIndex: number | null, over: Partial<WrapPlannedSet> = {}) =>
    Array.from({ length: count }, (_, i) => planned({ setId: `d${dayIndex}-${i}`, dayIndex, startTime: `${10 + i}:00`, endTime: `${10 + i}:30`, ...over }));
  const foldsOf = (kind: WrapCard['kind'], over: Partial<WrapResponse>, dayList = days(2)) =>
    buildWrapCards(wrap({ festival: { ...festival, days: dayList }, ...over })).find((c) => c.kind === kind)!.folds!;
  const must = { priority: 'must' } as const;

  it.each([[1, 3], [2, 2], [3, 1], [4, 0]])('has room for the Must sets of %i days: %i on each day', (count, rows) => {
    const sets = Array.from({ length: count }, (_, d) => on(5, d, must)).flat();
    expect(foldsOf('plan', { planned: sets }, days(count)).map((f) => f.rows.length)).toEqual(Array(count).fill(rows));
  });

  it('counts the sets of each day and names only its Must sets, in the order of the night', () => {
    const sets = [...on(3, 0), planned({ setId: 'closer', startTime: '00:30', ...must }), planned({ setId: 'opener', startTime: '14:00', ...must }), ...on(1, 1)];
    expect(foldsOf('plan', { planned: sets })).toEqual([
      { title: 'Saturday', note: '5 sets', rows: [{ name: 'OPENER', line: '2:00 PM · Main', must: true }, { name: 'CLOSER', line: '12:30 AM · Main', must: true }] },
      { title: 'Sunday', note: '1 set', rows: [] },
    ]);
  });

  it('draws no fold that says nothing new', () => {
    expect(foldsOf('plan', { planned: on(4, 0) })).toEqual([]);
    const lone = rated({ setId: 'a', rating: 5, note: 'wow' });
    expect(foldsOf('top', { topSets: [lone], allRatings: [lone] })).toEqual([]);
    expect(buildWrapCards(wrap({ allRatings: [lone] })).find((c) => c.kind === 'memory')!.folds).toBeUndefined();
    expect(foldsOf('summary', { planned: on(4, 0) })).toEqual([]);
    for (const card of buildWrapCards(wrap({ planned: [...on(4, 0, must), ...on(4, 1)], topSets: [lone], allRatings: [lone] }))) {
      for (const fold of card.folds ?? []) expect(fold.rows.length > 0 || (fold.title && fold.note), card.kind).toBeTruthy();
    }
  });

  it('adds up to the big number: sets without a day and the days after the third have a fold', () => {
    const notes = (sets: WrapPlannedSet[], n: number) => foldsOf('plan', { planned: sets }, days(n)).map((f) => [f.title, f.note]);
    expect(notes([...on(2, 0), ...on(3, null)], 2)).toEqual([['Saturday', '2 sets'], ['No day yet', '3 sets']]);
    expect(notes([0, 1, 2, 3, 4, 5].flatMap((d) => on(1, d)), 6)).toEqual([['Saturday', '1 set'], ['Sunday', '1 set'], ['Monday', '1 set'], ['Other days', '3 sets']]);
  });

  it('tells two Fridays apart by their date', () => {
    const weekends = [...days(1, 1), ...days(1, 8)].map((d) => ({ ...d, date: d.date.replace(/-(\d)$/, '-0$1') }));
    expect(foldsOf('plan', { planned: [...on(1, 0), ...on(1, 1)] }, weekends).map((f) => f.title)).toEqual(['Friday, Jan 1', 'Friday, Jan 8']);
  });

  it('gives each day its hours only when they add up to the big number', () => {
    const sets = [...on(3, 0), ...on(2, 1)];
    expect(foldsOf('summary', { planned: sets })).toEqual([{ title: 'Saturday', note: '1.5 hours', rows: [] }, { title: 'Sunday', note: '1 hour', rows: [] }]);
    const ratings = [rated({ setId: 'a', rating: 5 }), rated({ setId: 'b', rating: 4, dayIndex: 1 })];
    const stats = (totalHours: number) => ({ totalRated: 2, avgRating: 4.5, stagesVisited: 1, daysAttended: 2, totalHours });
    expect(foldsOf('summary', { topSets: ratings, allRatings: ratings, stats: stats(2) })).toHaveLength(2);
    expect(foldsOf('summary', { topSets: ratings, allRatings: ratings, stats: stats(7) })).toEqual([]);
  });

  it('says "1 hour" when the minutes round to it, and never "0 hours"', () => {
    const lasting = (dayIndex: number, endTime: string) => planned({ setId: `d${dayIndex}`, dayIndex, startTime: '22:00', endTime });
    const summaryOf = (...sets: WrapPlannedSet[]) => buildWrapCards(wrap({ festival: { ...festival, days: days(2) }, planned: sets })).find((c) => c.kind === 'summary')!;
    const [min2, min59, min61] = ['22:02', '22:59', '23:01'] as const;
    for (const end of [min59, min61]) {
      expect(summaryOf(lasting(0, end))).toMatchObject({ headline: '1 hour of music', dominant: { value: '1', label: 'hour of music' } });
    }
    expect(summaryOf(lasting(0, min59), lasting(1, min61)).folds!.map((f) => [f.title, f.note])).toEqual([['Saturday', '1 hour'], ['Sunday', '1 hour']]);
    // A day of 2 minutes takes the strips away; the big number stays.
    expect(summaryOf(lasting(0, min59), lasting(1, min2))).toMatchObject({ headline: '1 hour of music', folds: [] });
    expect(summaryOf(lasting(0, min2))).toMatchObject({ headline: 'Your festival in numbers', dominant: { value: '1', label: 'set planned' } });
  });

  it('names the hardest call in the order of its times, with its minutes', () => {
    const pair = [planned({ setId: 'late', startTime: '20:45', endTime: '22:00' }), planned({ setId: 'early', stageName: 'Dome' })];
    expect(foldsOf('clash', { planned: pair })).toEqual([
      { title: 'Hardest call', note: '15 min clash', rows: [{ name: 'EARLY', line: '8:00 PM · Dome' }, { name: 'LATE', line: '8:45 PM · Main' }] },
    ]);
  });

  it('lists the next two under one top set, and the first three of several equal ones', () => {
    const sets = (ratings: number[]) => ratings.map((rating, i) => rated({ setId: `s${i}`, rating }));
    const names = (ratings: number[]) => foldsOf('top', { topSets: sets(ratings), allRatings: sets(ratings) })[0]!.rows.map((r) => r.name);
    expect(names([5, 4, 4, 3])).toEqual(['S1', 'S2']);
    expect(names([5, 5, 5, 5])).toEqual(['S0', 'S1', 'S2']);
    const lead = buildWrapCards(wrap({ topSets: sets([5, 4]), allRatings: sets([5, 4]) }))[0]!.lead;
    expect(lead).toEqual({ name: 'S0', label: 'My top set, rated Fire' });
  });

  it('shows how many of the crew agreed', () => {
    const crew = { id: 'c1', name: 'Squad', memberCount: 5, photoAlbumUrl: null };
    expect(foldsOf('crew', { planned: [planned({ setId: 'a', crewAlso: 3 })], crew })).toEqual([{ rows: [{ name: 'A', line: 'Main · Sat', end: '4 of 5' }] }]);
  });
});

describe('selectSetsToRate', () => {
  // 2026-04-25 09:00 UTC is 02:00 PDT on the morning of day 1 (Apr 25).
  const nowMs = Date.UTC(2026, 3, 25, 9, 0);

  it('keeps ended unrated sets, same-day by start time, and drops TBA and rated', () => {
    const sets = [
      planned({ setId: 'late', dayIndex: 0, startTime: '22:00', endTime: '23:00' }),
      planned({ setId: 'early', dayIndex: 0, startTime: '18:00', endTime: '19:00' }),
      planned({ setId: 'done', dayIndex: 0, rating: 4 }),
      planned({ setId: 'tba', dayIndex: null }),
      planned({ setId: 'nostart', startTime: null }),
      planned({ setId: 'future', dayIndex: 1, startTime: '20:00', endTime: '21:00' }),
    ];
    expect(selectSetsToRate(sets, festival, nowMs).map((s) => s.setId)).toEqual(['early', 'late']);
  });

  it('reads times in the festival zone, not UTC', () => {
    // Day 0 21:00 to 22:00 PDT ends at 05:00 UTC Apr 25; one minute earlier it has not ended.
    const sets = [planned({ setId: 'a', dayIndex: 0, startTime: '21:00', endTime: '22:00' })];
    const endUtc = Date.UTC(2026, 3, 25, 5, 0);
    expect(selectSetsToRate(sets, festival, endUtc - 60_000)).toHaveLength(0);
    expect(selectSetsToRate(sets, festival, endUtc)).toHaveLength(1);
  });

  it('sorts yesterday before the day before', () => {
    const sets = [planned({ setId: 'd0', dayIndex: 0 }), planned({ setId: 'd1', dayIndex: 1 })];
    const later = Date.UTC(2026, 3, 27, 12, 0);
    expect(selectSetsToRate(sets, festival, later).map((s) => s.setId)).toEqual(['d1', 'd0']);
  });

  it('asks for a set that was added without a pick, and not for one that was missed', () => {
    const { priority: _priority, crewAlso: _crewAlso, ...added } = planned({ setId: 'added', startTime: '18:00', endTime: '19:00', caught: true });
    const sets = [planned({ setId: 'seen', caught: true }), planned({ setId: 'missed', caught: false }), planned({ setId: 'open' }), added];
    expect(selectSetsToRate(sets, festival, nowMs).map((s) => s.setId)).toEqual(['added', 'seen', 'open']);
  });
});

describe('isWrapUnlocked', () => {
  it('is locked during the festival and open after the last day', () => {
    expect(isWrapUnlocked(festival, new Date(Date.UTC(2026, 3, 25, 12, 0)))).toBe(false);
    expect(isWrapUnlocked(festival, new Date(Date.UTC(2026, 4, 5, 12, 0)))).toBe(true);
  });
});

describe('isWrapUpcoming', () => {
  it('is true only before the first day', () => {
    expect(isWrapUpcoming(festival, new Date(Date.UTC(2026, 3, 1, 12, 0)))).toBe(true);
    expect(isWrapUpcoming(festival, new Date(Date.UTC(2026, 3, 25, 12, 0)))).toBe(false);
    expect(isWrapUpcoming(festival, new Date(Date.UTC(2026, 4, 5, 12, 0)))).toBe(false);
  });
});

describe('wrapHandle', () => {
  it('writes the @name only when it is shown and known', () => {
    expect(wrapHandle('asir', true)).toBe('@asir');
    expect(wrapHandle('asir', false)).toBeNull();
    expect(wrapHandle(undefined, true)).toBeNull();
  });
});

describe('wrapByline', () => {
  it('joins handle and dates', () => {
    expect(wrapByline(festival, 'asir', true)).toBe('@asir · Apr 24–26, 2026');
  });
  it('drops the handle when hidden or missing', () => {
    expect(wrapByline(festival, 'asir', false)).toBe('Apr 24–26, 2026');
    expect(wrapByline(festival, null, true)).toBe('Apr 24–26, 2026');
  });
  it('shows only the handle when there are no days', () => {
    expect(wrapByline({ ...festival, days: [] }, 'asir', true)).toBe('@asir');
  });
  it('returns null when both parts are missing', () => {
    expect(wrapByline({ ...festival, days: [] }, null, true)).toBeNull();
  });
});

describe('added caught sets (caughtExtra)', () => {
  const extra = (over: Partial<WrapCaughtSet> & { setId: string }): WrapCaughtSet => ({
    artist: over.setId.toUpperCase(),
    stageId: 'st9',
    stageName: 'Forest',
    dayIndex: 1,
    startTime: '20:00',
    endTime: '22:00',
    rating: null,
    note: null,
    caught: true,
    ...over,
  });

  it('adds hours and stages from added sets', () => {
    const s = summarizePlan([planned({ setId: 'a', caught: true })], [extra({ setId: 'x' })]);
    expect(s).toMatchObject({ planned: 1, hours: 3, stages: 2 });
  });

  it('gives the days of a picked set and an added set their own hours', () => {
    const festival = { days: [{ dayIndex: 0, date: '2026-04-25', label: 'Saturday' }, { dayIndex: 1, date: '2026-04-26', label: 'Sunday' }] };
    const cards = buildWrapCards(wrap({ festival: { ...wrap({}).festival, ...festival }, planned: [planned({ setId: 'a', dayIndex: 0, caught: true })], caughtExtra: [extra({ setId: 'x' })] }));
    expect(cards.find((c) => c.kind === 'summary')!.folds!.map((f) => [f.title, f.note])).toEqual([['Saturday', '1 hour'], ['Sunday', '2 hours']]);
  });

  it('keeps every existing result when called with one argument', () => {
    expect(summarizePlan([planned({ setId: 'a' })])).toMatchObject({ hours: 1, stages: 1 });
  });

  it('emits the summary card for a wrap with only caughtExtra', () => {
    const cards = buildWrapCards(wrap({ caughtExtra: [extra({ setId: 'x' })] }));
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ kind: 'summary', headline: '2 hours of music' });
  });

  it('behaves as before when caughtExtra is undefined', () => {
    expect(buildWrapCards(wrap({ caughtExtra: undefined }))).toEqual([]);
  });
});

describe('historyFacts', () => {
  const row = {
    festivalId: 'f1', festivalName: 'Test Fest', startDate: null, endDate: null,
    totalRated: 3, avgRating: 4.5, stagesVisited: 2, daysAttended: 2, totalHours: 5,
  };

  it('says only what was rated, with no average, stage, day or hour count', () => {
    expect(historyFacts(row)).toEqual(['3 sets rated']);
  });

  it('uses the singular for one', () => {
    expect(historyFacts({ ...row, totalRated: 1 })).toEqual(['1 set rated']);
  });
});

describe('sortRatingsForWrap and artistOf', () => {
  const ratedSet = (setId: string, rating: number, startTime: string | null): WrapRatedSet => ({
    setId,
    rating,
    note: null,
    artist: setId,
    stageId: null,
    stageName: null,
    dayIndex: 0,
    startTime,
    endTime: null,
  });

  it('sorts by rating, then start time, without mutating the input', () => {
    const input = [ratedSet('late', 5, '22:00'), ratedSet('low', 3, '10:00'), ratedSet('early', 5, '18:00')];
    expect(sortRatingsForWrap(input).map((r) => r.setId)).toEqual(['early', 'late', 'low']);
    expect(input.map((r) => r.setId)).toEqual(['late', 'low', 'early']);
  });

  it('puts an after-midnight set after the evening ones, and a set with no time first', () => {
    const input = [ratedSet('closer', 5, '00:30'), ratedSet('tba1', 5, null), ratedSet('opener', 5, '14:00'), ratedSet('tba2', 5, null)];
    expect(sortRatingsForWrap(input).map((r) => r.setId)).toEqual(['tba1', 'tba2', 'opener', 'closer']);
  });

  it('falls back to Unknown artist, never a set id', () => {
    expect(artistOf({ artist: null })).toBe('Unknown artist');
    expect(artistOf({ artist: 'Aurora' })).toBe('Aurora');
  });
});
