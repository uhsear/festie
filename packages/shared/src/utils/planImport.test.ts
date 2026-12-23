import { describe, it, expect, vi } from 'vitest';
import { applyPlanImport, previewPlanImport } from './planImport';
import { PLAN_SNAPSHOT_VERSION, type PlanSnapshot } from './planSnapshot';

function snapshot(picks: PlanSnapshot['picks'], festivalId = 'f1'): PlanSnapshot {
  return { v: PLAN_SNAPSHOT_VERSION, festivalId, festivalName: 'Fest', picks };
}

const setIds = new Set(['a', 'b', 'c', 'd']);

describe('previewPlanImport', () => {
  it('adds a new pick and records its previous value as undefined', () => {
    const p = previewPlanImport(snapshot([{ setId: 'a', priority: 'want' }]), {
      currentFestivalId: 'f1',
      picks: {},
      setIds,
    });
    expect(p.festivalMismatch).toBe(false);
    expect(p.toAdd).toEqual([{ setId: 'a', priority: 'want-to-see' }]);
    expect(p.total).toBe(1);
    expect('a' in p.previous).toBe(true);
    expect(p.previous.a).toBeUndefined();
  });

  it('upgrades a weaker pick and records the old value', () => {
    const p = previewPlanImport(snapshot([{ setId: 'b', priority: 'must' }]), {
      currentFestivalId: 'f1',
      picks: { b: 'maybe' },
      setIds,
    });
    expect(p.toAdd).toEqual([{ setId: 'b', priority: 'must' }]);
    expect(p.previous).toEqual({ b: 'maybe' });
  });

  it('counts an equal or stronger existing pick as already have', () => {
    const p = previewPlanImport(
      snapshot([
        { setId: 'a', priority: 'maybe' },
        { setId: 'b', priority: 'want' },
      ]),
      { currentFestivalId: 'f1', picks: { a: 'must', b: 'want-to-see' }, setIds },
    );
    expect(p.toAdd).toEqual([]);
    expect(p.alreadyHave).toBe(2);
    expect(p.previous).toEqual({});
  });

  it('counts a set id that is not in the lineup', () => {
    const p = previewPlanImport(
      snapshot([
        { setId: 'zzz', priority: 'must' },
        { setId: 'c', priority: 'maybe' },
      ]),
      { currentFestivalId: 'f1', picks: {}, setIds },
    );
    expect(p.notInLineup).toBe(1);
    expect(p.toAdd).toEqual([{ setId: 'c', priority: 'maybe' }]);
    expect(p.total).toBe(2);
  });

  it('returns festivalMismatch and nothing to add for another festival', () => {
    const p = previewPlanImport(snapshot([{ setId: 'a', priority: 'must' }], 'other'), {
      currentFestivalId: 'f1',
      picks: {},
      setIds,
    });
    expect(p.festivalMismatch).toBe(true);
    expect(p.toAdd).toEqual([]);
    expect(p.total).toBe(1);
  });

  it('returns festivalMismatch when there is no profile', () => {
    const p = previewPlanImport(snapshot([{ setId: 'a', priority: 'must' }]), {
      currentFestivalId: 'f1',
      picks: undefined,
      setIds,
    });
    expect(p.festivalMismatch).toBe(true);
    expect(p.toAdd).toEqual([]);
  });

  it('keeps the strongest priority when the snapshot repeats a set', () => {
    const p = previewPlanImport(
      snapshot([
        { setId: 'd', priority: 'maybe' },
        { setId: 'd', priority: 'must' },
      ]),
      { currentFestivalId: 'f1', picks: {}, setIds },
    );
    expect(p.toAdd).toEqual([{ setId: 'd', priority: 'must' }]);
  });
});

describe('applyPlanImport', () => {
  it('saves one batch per priority and sums the real changed counts', async () => {
    const preview = previewPlanImport(
      snapshot([
        { setId: 'a', priority: 'must' },
        { setId: 'b', priority: 'want' },
        { setId: 'c', priority: 'must' },
      ]),
      { currentFestivalId: 'f1', picks: {}, setIds },
    );
    const save = vi.fn(async (ids: string[]) => ids.length);
    expect(await applyPlanImport(preview, save)).toBe(3);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenCalledWith(['a', 'c'], 'must');
    expect(save).toHaveBeenCalledWith(['b'], 'want-to-see');
  });

  // The offline queue coalesces per call, so the order and the one-at-a-time writes both matter.
  it('saves priorities one at a time, in the order they first appear', async () => {
    const preview = previewPlanImport(
      snapshot([
        { setId: 'a', priority: 'maybe' },
        { setId: 'b', priority: 'must' },
        { setId: 'c', priority: 'want' },
      ]),
      { currentFestivalId: 'f1', picks: {}, setIds },
    );
    const log: string[] = [];
    await applyPlanImport(preview, async (ids, priority) => {
      log.push(`start ${priority}`);
      await Promise.resolve();
      log.push(`end ${priority}`);
      return ids.length;
    });
    expect(log).toEqual(['start maybe', 'end maybe', 'start must', 'end must', 'start want-to-see', 'end want-to-see']);
  });

  it('writes nothing for an empty preview', async () => {
    const save = vi.fn(async () => 0);
    const preview = previewPlanImport(snapshot([{ setId: 'a', priority: 'must' }], 'other'), { currentFestivalId: 'f1', picks: {}, setIds });
    expect(await applyPlanImport(preview, save)).toBe(0);
    expect(save).not.toHaveBeenCalled();
  });
});
