import type { WrapPlannedSet, WrapRatedSet, WrapResponse } from '../types/wrap';

let id = 0;
/** One picked set: `{ priority: 'must', rating: 5 }` and the like go last. */
export const plannedSet = (artist: string, dayIndex: number | null, startTime: string | null, endTime: string | null, over: Partial<WrapPlannedSet> = {}): WrapPlannedSet => ({
  setId: `set-${id++}`, artist, stageId: 'neon', stageName: 'Neon Garden', dayIndex, startTime, endTime, priority: 'want-to-see', rating: null, note: null, crewAlso: null, caught: null, ...over,
});
export const ratedSet = (artist: string, rating: number, over: Partial<WrapRatedSet> = {}): WrapRatedSet => ({
  setId: `set-${id++}`, artist, stageId: 'neon', stageName: 'Neon Garden', dayIndex: 0, startTime: '20:00', endTime: '21:00', rating, note: null, ...over,
});
export const wrapResponse = (over: Partial<WrapResponse> = {}): WrapResponse => ({
  stats: { totalRated: 0, avgRating: null, stagesVisited: 0, daysAttended: 0, totalHours: 0 },
  topSets: [],
  allRatings: [],
  festival: { id: 'f', name: 'Moonlit Orchard Fest 2027', timeZone: null, days: [{ date: '2027-01-23', label: null }, { date: '2027-01-24', label: null }] },
  planned: [],
  crew: null,
  ...over,
});
