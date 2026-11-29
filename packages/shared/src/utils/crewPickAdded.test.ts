import { describe, it, expect } from 'vitest';
import { makeFestivalSet } from '../test-fixtures/festivalSet';
import { crewPickAddedMessage } from './crewPickAdded';
import type { FestivalDay, FestivalSet } from '../types/domain';

const mk = (over: Partial<FestivalSet> & { id: string }): FestivalSet => makeFestivalSet({ dayIndex: 0, ...over });
const day = (id: string, date: string): FestivalDay => ({
  id, festivalId: 'fest-1', date, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
});
const DAYS = [day('d0', '2026-06-15'), day('d1', '2026-06-16')];

describe('crewPickAddedMessage', () => {
  it('says only "Added" when nothing clashes', () => {
    const a = mk({ id: 'a', artist: 'Alpha', startTime: '14:00', endTime: '15:00' });
    const b = mk({ id: 'b', artist: 'Beta', startTime: '16:00', endTime: '17:00' });
    expect(crewPickAddedMessage({ set: b, priority: 'must', sets: [a, b], myPicks: { a: 'must' }, days: DAYS })).toBe('Added Beta.');
  });

  it('names the overlapping pick', () => {
    const a = mk({ id: 'a', artist: 'Alpha', startTime: '14:00', endTime: '15:00' });
    const b = mk({ id: 'b', artist: 'Beta', startTime: '14:30', endTime: '15:30' });
    expect(crewPickAddedMessage({ set: b, priority: 'want-to-see', sets: [a, b], myPicks: { a: 'must' }, days: DAYS })).toBe(
      'Added Beta. Clashes with Alpha.',
    );
  });

  it('finds a clash on the second festival day', () => {
    const a = mk({ id: 'a', artist: 'Alpha', dayIndex: 1, startTime: '14:00', endTime: '15:00' });
    const b = mk({ id: 'b', artist: 'Beta', dayIndex: 1, startTime: '14:30', endTime: '15:30' });
    expect(crewPickAddedMessage({ set: b, priority: 'must', sets: [a, b], myPicks: { a: 'maybe' }, days: DAYS })).toBe(
      'Added Beta. Clashes with Alpha.',
    );
  });

  it('uses the b2b display name and ignores clashes that do not involve the new set', () => {
    const a = mk({ id: 'a', artist: 'Alpha', startTime: '14:00', endTime: '15:00' });
    const c = mk({ id: 'c', artist: 'Gamma', startTime: '14:30', endTime: '15:30' });
    const b = mk({ id: 'b', artist: 'X b2b Y', startTime: '20:00', endTime: '21:00' });
    const msg = crewPickAddedMessage({ set: b, priority: 'must', sets: [a, b, c], myPicks: { a: 'must', c: 'must' }, days: DAYS });
    expect(msg).toBe('Added X b2b Y.');
  });
});
