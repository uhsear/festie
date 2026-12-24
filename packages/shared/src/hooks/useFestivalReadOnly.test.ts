// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useFestivalStore } from '../stores/festivalStore';
import { useFestivalEnded, useFestivalReadOnly } from './useFestivalReadOnly';

const load = (festival: object | null) =>
  useFestivalStore.setState({ currentFestival: festival as never, days: [{ date: '2026-06-10' }, { date: '2026-06-11' }] as never });
const ended = (crew?: { festivalId?: string | null } | null) => renderHook(() => useFestivalEnded(crew)).result.current;

describe('useFestivalEnded', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-12T07:00:00Z') }));
  afterEach(() => vi.useRealTimers());

  it('is true from 06:00 after the last day, while the festival is not read-only yet', () => {
    load({ id: 'f1', timeZone: 'UTC' });
    expect(ended()).toBe(true);
    expect(renderHook(() => useFestivalReadOnly()).result.current).toBe(false);
    vi.setSystemTime(new Date('2026-06-12T05:00:00Z'));
    expect(ended()).toBe(false);
  });

  it('is true for an archived festival whatever its days say', () => {
    vi.setSystemTime(new Date('2026-06-01T12:00:00Z'));
    load({ id: 'f1', timeZone: 'UTC', archivedAt: '2026-05-01T00:00:00Z' });
    expect(ended()).toBe(true);
  });

  it("answers for the crew's festival, so a crew of another festival is not ended", () => {
    load({ id: 'f1', timeZone: 'UTC' });
    expect(ended({ festivalId: 'f1' })).toBe(true);
    expect(ended({ festivalId: 'f2' })).toBe(false);
  });

  it('is false with no festival', () => {
    load(null);
    expect(ended()).toBe(false);
  });
});
