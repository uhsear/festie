import { describe, it, expect } from 'vitest';
import { makeFestivalSet } from '../test-fixtures/festivalSet';
import {
  NOTE_MAX_LENGTH,
  SPLIT_PLAN_PREFIX,
  buildSplitPlan,
  findSplitPlanLine,
  invertChange,
  planClearSplit,
  planKeep,
  planSplit,
  savedSplitPlan,
  type ClashChange,
  type SplitContext,
} from './clashPlan';
import { formatClock } from './format';
import { buildPickConflicts, type ConflictGroup } from './pickConflicts';
import type { FestivalDay, FestivalSet, Priority } from '../types/domain';

const DAYS: FestivalDay[] = [{ id: 'd0', festivalId: 'f1', date: '2026-06-13', createdAt: '', updatedAt: '' }];

// 0.0036 degrees of latitude is about 400 m: a 6 minute walk.
const STAGES = [
  { id: 'other', latitude: 40.0, longitude: -74.0 },
  { id: 'main', latitude: 40.0036, longitude: -74.0 },
];

const CTX: SplitContext = {
  timeZone: 'UTC',
  nowMs: 0,
  stageName: (id) => (id === 'main' ? 'Main Stage' : 'Other Stage'),
  stageNames: ['Main Stage', 'Other Stage', 'Forest'],
};

function makeSet(id: string, startTime: string, endTime: string, stageId = 'other'): FestivalSet {
  return makeFestivalSet({ id, festivalId: 'f1', stageId, dayIndex: 0, startTime, endTime, artist: id.toUpperCase(), createdAt: '', updatedAt: '' });
}

function group(sets: FestivalSet[], myPicks: Record<string, Priority>, withStages = true): ConflictGroup {
  const groups = buildPickConflicts({
    sets,
    myPicks,
    selectedDay: 0,
    days: DAYS,
    timeZone: 'UTC',
    ...(withStages ? { stages: STAGES } : {}),
  });
  expect(groups).toHaveLength(1);
  return groups[0]!;
}

const splitGroup = () =>
  group([makeSet('a', '21:00', '22:30'), makeSet('b', '21:30', '23:00', 'main')], { a: 'want-to-see', b: 'must' });

const SPLIT_SENTENCE = 'See the first 24 min of A, leave at 9:24 PM and walk 6 min to Main Stage for B.';

describe('buildSplitPlan', () => {
  it('leaves the earlier set in time to walk to the kept later set', () => {
    const plan = buildSplitPlan(splitGroup(), CTX);
    expect(plan).toEqual({
      leaveSetId: 'a',
      joinSetId: 'b',
      keepSetId: 'b',
      leaveAtMs: Date.UTC(2026, 5, 13, 21, 24),
      walkMinutes: 6,
      sentence: SPLIT_SENTENCE,
    });
  });

  it('catches the end of the later set when the earlier one is kept, without a walk', () => {
    const g = group(
      [makeSet('a', '21:00', '22:30'), makeSet('b', '21:30', '23:00', 'main')],
      { a: 'must', b: 'maybe' },
      false,
    );
    expect(buildSplitPlan(g, CTX)?.sentence).toBe('See all of A, then go to Main Stage for the last 30 min of B.');
  });

  it('has no split when the kept set contains the other', () => {
    const g = group([makeSet('a', '21:00', '23:00'), makeSet('b', '21:30', '22:30', 'main')], {
      a: 'must',
      b: 'maybe',
    });
    expect(buildSplitPlan(g, CTX)).toBeNull();
  });

  it.each([['inside the other', '22:30'], ['to the same end', '23:00']])('leaves for the start of a kept set that plays %s', (_, end) => {
    const g = group([makeSet('a', '21:00', '23:00'), makeSet('b', '21:30', end, 'main')], { a: 'maybe', b: 'must' });
    expect(buildSplitPlan(g, CTX)?.sentence).toBe(SPLIT_SENTENCE);
    // The saved line is found, read and cleared like every other plan.
    const notes = { a: (planSplit(g, undefined, CTX) as ClashChange).notes[0]!.to! };
    expect(savedSplitPlan(g, notes, CTX)).toBe(SPLIT_SENTENCE);
    expect(planClearSplit(g, notes)?.notes[0]!.to).toBe('');
  });

  it('has no split when it leaves less than 10 minutes of the set', () => {
    // Leave at 21:09 for a 6 min walk: 9 minutes of A.
    const g = group([makeSet('a', '21:00', '22:00'), makeSet('b', '21:15', '22:30', 'main')], {
      a: 'maybe',
      b: 'must',
    });
    expect(buildSplitPlan(g, CTX)).toBeNull();
  });
});

describe('planKeep', () => {
  it('removes the other pick', () => {
    const change = planKeep(splitGroup(), 'b');
    expect(change).toEqual({
      picks: [{ setId: 'a', from: 'want-to-see', to: null }],
      notes: [],
      message: 'Kept B. A is off your picks.',
    });
  });

  it('removes every other pick of a 3-pick group', () => {
    const g = group([makeSet('a', '20:00', '21:00'), makeSet('b', '20:30', '21:30'), makeSet('c', '21:15', '22:00')], {
      a: 'maybe',
      b: 'must',
      c: 'maybe',
    });
    const change = planKeep(g, 'b');
    expect(change.picks.map((p) => p.setId)).toEqual(['a', 'c']);
    expect(change.picks.every((p) => p.to === null)).toBe(true);
    expect(change.message).toBe('Kept B. 2 sets are off your picks.');
  });
});

describe('planSplit', () => {
  it('writes the plan into an empty note', () => {
    const change = planSplit(splitGroup(), undefined, CTX);
    expect(change).toEqual({
      picks: [],
      notes: [{ setId: 'a', from: undefined, to: SPLIT_PLAN_PREFIX + SPLIT_SENTENCE }],
      message: 'Split plan saved in your note on A.',
    });
  });

  it('appends the plan on a new line to an existing note', () => {
    const change = planSplit(splitGroup(), { a: 'Bring earplugs' }, CTX) as ClashChange;
    expect(change.notes[0]!.to).toBe(`Bring earplugs\n${SPLIT_PLAN_PREFIX}${SPLIT_SENTENCE}`);
  });

  it('refuses when the note would get too long', () => {
    expect(planSplit(splitGroup(), { a: 'x'.repeat(990) }, CTX)).toEqual({
      error: 'Your note on A is full. Shorten it, then try Split again.',
    });
    expect(990 + 1 + SPLIT_PLAN_PREFIX.length + SPLIT_SENTENCE.length).toBeGreaterThan(NOTE_MAX_LENGTH);
  });

  it('refuses when the sets cannot be split', () => {
    const g = group([makeSet('a', '21:00', '23:00'), makeSet('b', '21:30', '22:30', 'main')], {
      a: 'must',
      b: 'maybe',
    });
    expect(planSplit(g, undefined, CTX)).toEqual({ error: 'These sets cannot be split.' });
  });
});

describe('findSplitPlanLine and planClearSplit', () => {
  const line = SPLIT_PLAN_PREFIX + SPLIT_SENTENCE;
  const notes = { a: `Bring earplugs\n${line}\nMeet Sam after` };

  it('finds the plan line in the note of the set you leave', () => {
    expect(findSplitPlanLine(splitGroup(), notes)).toBe(line);
    expect(findSplitPlanLine(splitGroup(), { a: 'Bring earplugs' })).toBeNull();
    expect(findSplitPlanLine(splitGroup(), undefined)).toBeNull();
  });

  it('removes only the plan line', () => {
    expect(planClearSplit(splitGroup(), notes)).toEqual({
      picks: [],
      notes: [{ setId: 'a', from: notes.a, to: 'Bring earplugs\nMeet Sam after' }],
      message: 'Split plan removed.',
    });
    expect(planClearSplit(splitGroup(), { a: 'Bring earplugs' })).toBeNull();
  });
});

describe('invertChange', () => {
  it('swaps every write and inverts back to the original', () => {
    const keep = planKeep(splitGroup(), 'b');
    expect(invertChange(keep).picks).toEqual([{ setId: 'a', from: null, to: 'want-to-see' }]);
    expect(invertChange(invertChange(keep))).toEqual(keep);

    const split = planSplit(splitGroup(), undefined, CTX) as ClashChange;
    expect(invertChange(split).notes).toEqual([
      { setId: 'a', from: SPLIT_PLAN_PREFIX + SPLIT_SENTENCE, to: undefined },
    ]);
    expect(invertChange(invertChange(split))).toEqual(split);
  });
});

describe('a split plan never lies in the past', () => {
  const at = (h: number, m: number, sec = 0) => Date.UTC(2026, 5, 13, h, m, sec);
  const ctxAt = (nowMs: number): SplitContext => ({ ...CTX, nowMs });
  /** A is kept, so the plan is to leave when A ends at 22:30. */
  const keepFirst = () =>
    group([makeSet('a', '21:00', '22:30'), makeSet('b', '21:30', '23:00', 'main')], { a: 'must', b: 'maybe' });

  it('keeps the sentence while its leaving time is still to come', () => {
    expect(buildSplitPlan(splitGroup(), ctxAt(at(21, 23, 59)))).toEqual(buildSplitPlan(splitGroup(), CTX));
  });

  it('says leave now from the leaving time on', () => {
    expect(buildSplitPlan(splitGroup(), ctxAt(at(21, 24)))?.sentence).toBe('Leave now and you catch the last 1 h 30 min of B.');
    expect(buildSplitPlan(splitGroup(), ctxAt(at(21, 40)))).toMatchObject({
      leaveAtMs: at(21, 40),
      sentence: 'Leave now and you catch the last 1 h 14 min of B.',
    });
    expect(buildSplitPlan(keepFirst(), ctxAt(at(22, 29)))?.sentence).toBe('See all of A, then walk 6 min to Main Stage for the last 24 min of B.');
    expect(buildSplitPlan(keepFirst(), ctxAt(at(22, 35)))?.sentence).toBe('Leave now and you catch the last 19 min of B.');
  });

  it('has no plan once less than 10 minutes of the later set remain after the walk', () => {
    expect(buildSplitPlan(splitGroup(), ctxAt(at(22, 44)))?.sentence).toBe('Leave now and you catch the last 10 min of B.');
    expect(buildSplitPlan(splitGroup(), ctxAt(at(22, 45)))).toBeNull();
    expect(buildSplitPlan(splitGroup(), ctxAt(at(23, 30)))).toBeNull();
    expect(planSplit(splitGroup(), undefined, ctxAt(at(22, 45)))).toEqual({ error: 'These sets cannot be split.' });
  });

  it('counts no walk when the walk is not known', () => {
    const g = group([makeSet('a', '21:00', '22:30'), makeSet('b', '21:30', '23:00', 'main')], { a: 'maybe', b: 'must' }, false);
    expect(buildSplitPlan(g, ctxAt(at(22, 0)))?.sentence).toBe('Leave now and you catch the last 1 h of B.');
  });

  it('offers no split now that was not worth it before', () => {
    const g = group([makeSet('a', '21:00', '22:00'), makeSet('b', '21:15', '22:30', 'main')], { a: 'maybe', b: 'must' });
    expect(buildSplitPlan(g, ctxAt(at(21, 30)))).toBeNull();
  });

  it('has no split for the same start or for three sets', () => {
    const same = group([makeSet('a', '21:00', '22:00'), makeSet('b', '21:00', '22:30', 'main')], { a: 'maybe', b: 'must' });
    const three = group([makeSet('a', '21:00', '22:00'), makeSet('b', '21:30', '22:30'), makeSet('c', '22:15', '23:00')], { a: 'must', b: 'must', c: 'must' });
    for (const g of [same, three]) expect(buildSplitPlan(g, ctxAt(at(21, 40)))).toBeNull();
  });

  it('saves the clock time in the note, never "now"', () => {
    const change = planSplit(splitGroup(), undefined, ctxAt(at(21, 40))) as ClashChange;
    expect(change.notes[0]!.to).toBe(`${SPLIT_PLAN_PREFIX}See the first 40 min of A, leave at 9:40 PM and walk 6 min to Main Stage for B.`);
    // The saved line is found again, so the plan can be read and cleared.
    const notes = { a: change.notes[0]!.to! };
    expect(savedSplitPlan(splitGroup(), notes, ctxAt(at(21, 41)))).toBe('Leave now and you catch the last 1 h 13 min of B.');
    expect(planClearSplit(splitGroup(), notes)?.notes[0]!.to).toBe('');
  });

  describe('a saved plan', () => {
    const notes = { a: `Bring earplugs\n${SPLIT_PLAN_PREFIX}${SPLIT_SENTENCE}` };

    it('reads as it was saved until its leaving time, then as the plan of this minute, then not at all', () => {
      expect(savedSplitPlan(splitGroup(), notes, CTX)).toBe(SPLIT_SENTENCE);
      expect(savedSplitPlan(splitGroup(), notes, ctxAt(at(12, 0)))).toBe(SPLIT_SENTENCE);
      expect(savedSplitPlan(splitGroup(), notes, ctxAt(at(21, 23, 59)))).toBe(SPLIT_SENTENCE);
      expect(savedSplitPlan(splitGroup(), notes, ctxAt(at(21, 30)))).toBe('Leave now and you catch the last 1 h 24 min of B.');
      expect(savedSplitPlan(splitGroup(), notes, ctxAt(at(22, 50)))).toBeNull();
    });

    it('follows a set that moved', () => {
      const moved = group([makeSet('a', '21:00', '22:30'), makeSet('b', '22:00', '23:30', 'main')], { a: 'want-to-see', b: 'must' });
      expect(savedSplitPlan(moved, notes, ctxAt(at(21, 40)))).toBe('See the first 54 min of A, leave at 9:54 PM and walk 6 min to Main Stage for B.');
    });

    it('keeps "See all of" until the first set ends', () => {
      const sentence = buildSplitPlan(keepFirst(), CTX)!.sentence;
      const saved = { a: SPLIT_PLAN_PREFIX + sentence };
      expect(savedSplitPlan(keepFirst(), saved, ctxAt(at(22, 0)))).toBe(sentence);
      expect(savedSplitPlan(keepFirst(), saved, ctxAt(at(22, 30)))).toBe('Leave now and you catch the last 24 min of B.');
    });

    it('names the stage and the minutes of now, not the saved ones', () => {
      const oldStage = { a: `${SPLIT_PLAN_PREFIX}${SPLIT_SENTENCE.replace('Main Stage', 'St. Mary Stage')}` };
      const renamed = { ...CTX, stageName: () => 'St. Mary Stage' };
      const oldStageWord = { a: `${SPLIT_PLAN_PREFIX}${SPLIT_SENTENCE.replace('Main Stage', 'Forest')}` };
      expect(savedSplitPlan(splitGroup(), oldStageWord, CTX)).toBe(SPLIT_SENTENCE);
      expect(savedSplitPlan(splitGroup(), oldStage, renamed)).toBe(oldStage.a.slice(SPLIT_PLAN_PREFIX.length));
      expect(savedSplitPlan(splitGroup(), oldStage, { ...renamed, nowMs: at(21, 30) })).toBe('Leave now and you catch the last 1 h 24 min of B.');

      const oldEnd = { a: `${SPLIT_PLAN_PREFIX}See all of A, then walk 6 min to Main Stage for the last 1 h 9 min of B.` };
      expect(savedSplitPlan(keepFirst(), oldEnd, CTX)).toBe('See all of A, then walk 6 min to Main Stage for the last 24 min of B.');
      // No walk time: other sentences, the same rule.
      const noWalk = (a: Priority, b: Priority) =>
        group([makeSet('a', '21:00', '22:30'), makeSet('b', '21:30', '23:00', 'main')], { a, b }, false);
      expect(savedSplitPlan(noWalk('maybe', 'must'), { a: `${SPLIT_PLAN_PREFIX}See the first 24 min of A, then leave at 9:24 PM for B at Forest.` }, CTX)).toBe(
        'See the first 30 min of A, then leave at 9:30 PM for B at Main Stage.',
      );
      expect(savedSplitPlan(noWalk('must', 'maybe'), { a: `${SPLIT_PLAN_PREFIX}See all of A, then go to Forest for the last 5 min of B.` }, CTX)).toBe(
        'See all of A, then go to Main Stage for the last 30 min of B.',
      );
    });

    it('follows a changed priority, so it names the time of the set page', () => {
      expect(savedSplitPlan(keepFirst(), notes, CTX)).toBe('See all of A, then walk 6 min to Main Stage for the last 24 min of B.');
    });

    it('is the plan of now for a line that a phone with another clock saved', () => {
      for (const clock of ['21:24', '21.24', '9:24 pm', '9:24 p. m.', '9:24 p.m.', '오후 9:24', '下午9:24', '٩:٢٤ م']) {
        const line = { a: SPLIT_PLAN_PREFIX + SPLIT_SENTENCE.replace('9:24 PM', clock) };
        expect([clock, savedSplitPlan(splitGroup(), line, CTX)]).toEqual([clock, SPLIT_SENTENCE]);
      }
    });

    it('never changes words that the person wrote, before or after the leaving time', () => {
      const own = [
        'Go to B.',
        'leave at 9:00 PM for B',
        `${SPLIT_SENTENCE} Meet Sam at the bar.`,
        SPLIT_SENTENCE.replace('9:24 PM', '9:00 PM or so'),
        SPLIT_SENTENCE.replace('of A', 'of A (front left)'),
        'See all of A, then go to Main Stage. Sam is there for the last 5 min of B.',
        'See the first 24 min of A, then leave at 9:24 PM for B at Main Stage, meet Sam at the bar.',
        SPLIT_SENTENCE.replace('Main Stage', 'Main Stage with Sam and Alex'),
        SPLIT_SENTENCE.replace('Main Stage', 'the bar at Main Stage'),
        'See all of A, then go to Main Stage with Sam for the last 30 min of B.',
      ];
      for (const words of own) {
        const mine = { a: `Bring earplugs\n${SPLIT_PLAN_PREFIX}${words}` };
        for (const nowMs of [0, at(21, 30), at(22, 50)]) {
          expect(savedSplitPlan(splitGroup(), mine, ctxAt(nowMs))).toBe(words);
        }
      }
    });

    it.each(['en-US', 'en-CA', 'en-GB', 'fr-CA', 'fr-FR', 'el-GR', 'ms-MY', 'sq-AL', 'ko-KR', 'ja-JP', 'zh-TW', 'es-MX', 'es-CO', 'ar-EG', 'hi-IN', 'fi-FI'])(
      'reads its own line with the clock of %s',
      (locale) => {
        for (const time of [at(9, 24), at(21, 24)]) {
          const line = SPLIT_SENTENCE.replace('9:24 PM', formatClock(time, 'UTC', locale));
          expect(savedSplitPlan(splitGroup(), { a: SPLIT_PLAN_PREFIX + line }, ctxAt(0))).toBe(SPLIT_SENTENCE);
        }
      },
    );

    it('reads its own line with AM or PM before the time', () => {
      const line = SPLIT_SENTENCE.replace('9:24 PM', 'PM 9:24');
      expect(savedSplitPlan(splitGroup(), { a: SPLIT_PLAN_PREFIX + line }, ctxAt(0))).toBe(SPLIT_SENTENCE);
    });

    it('reads names with signs of a pattern in them', () => {
      const g = splitGroup();
      g.picks[0]!.set = { ...g.picks[0]!.set, artist: 'A$AP (Live) [2.0]' };
      g.picks[1]!.set = { ...g.picks[1]!.set, artist: 'Who? + *' };
      const sentence = buildSplitPlan(g, CTX)!.sentence;
      const line = { a: SPLIT_PLAN_PREFIX + sentence.replace('Main Stage', 'Forest') };
      expect(savedSplitPlan(g, line, CTX)).toBe(sentence);
    });

    it('is null without a saved line', () => {
      expect(savedSplitPlan(splitGroup(), { a: 'Bring earplugs' }, ctxAt(at(21, 30)))).toBeNull();
      expect(savedSplitPlan(splitGroup(), undefined, ctxAt(at(21, 30)))).toBeNull();
    });
  });
});
