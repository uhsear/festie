import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { UseQueryResult } from '@tanstack/react-query';
import type { ManageFestival } from '@festie/shared/services/organizer';
import ManageFestivalList from '../manage/ManageFestivalList';
import FestivalStatusPanel from './FestivalStatusPanel';

vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }) }));

const STATE = /^(Published|Happening now|Finished|Draft)$/;

const editorWord = (saved: React.ComponentProps<typeof FestivalStatusPanel>['saved'], publishedAt: string | null = '2026-11-03T00:00:00.000Z') => {
  render(
    <FestivalStatusPanel
      festivalId="f1"
      name="Fest"
      meta={{ publishedAt, checklist: [] }}
      dirty={false}
      saved={saved}
      onPublished={vi.fn()}
      onImport={vi.fn()}
      onEditMap={vi.fn()}
      organizer={{ role: 'owner', orgName: 'Venue A', orgStatus: 'active', verified: false }}
    />,
  );
  const word = screen.getByText(STATE).textContent;
  cleanup();
  return word;
};

const listWord = (startDate: string, endDate: string) => {
  const festival: ManageFestival = {
    id: 'f1', name: 'Fest', location: '', organizationId: 'o1', slug: null, published: true, deleted: false,
    publishRequestedAt: null, publishReviewNote: null, updatedAt: '2026-11-01T00:00:00.000Z', startDate, endDate,
  };
  const query = { isPending: false, isError: false, data: [festival], refetch: vi.fn() } as unknown as UseQueryResult<ManageFestival[]>;
  render(
    <ManageFestivalList
      query={query}
      organizations={[{ id: 'o1', name: 'Venue A', role: 'owner', status: 'active', verified: false }]}
      onOpen={vi.fn()}
      onNew={vi.fn()}
      onDelete={vi.fn()}
    />,
  );
  const word = screen.getByText(STATE).textContent;
  cleanup();
  return word;
};

describe('the state of a published festival in the organizer editor', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => void vi.useRealTimers());

  it.each([
    ['2026-12-25T12:00:00Z', 'Published'],
    ['2027-01-01T12:00:00Z', 'Happening now'],
    ['2027-01-05T12:00:00Z', 'Finished'],
  ])('is the word of the festival list on %s: %s', (now, word) => {
    vi.setSystemTime(new Date(now));
    // Days out of order and one without a date yet, over New Year.
    const days = [{ date: '2027-01-02' }, { date: '' }, { date: '2026-12-31' }];
    expect(editorWord({ days, timeZone: 'America/New_York' })).toBe(word);
    expect(listWord('2026-12-31', '2027-01-02')).toBe(word);
  });

  it('reads the day in the zone of the festival, not of the device', () => {
    // March 6 has started in Tokyo and nowhere west of it.
    vi.setSystemTime(new Date('2027-03-05T16:00:00Z'));
    expect(editorWord({ days: [{ date: '2027-03-06' }], timeZone: 'Asia/Tokyo' })).toBe('Happening now');
    expect(editorWord({ days: [{ date: '2027-03-06' }], timeZone: 'America/Los_Angeles' })).toBe('Published');
  });

  it('stays Published without dates, and Draft for a draft with past dates', () => {
    vi.setSystemTime(new Date('2027-03-05T16:00:00Z'));
    expect(editorWord({ days: [] })).toBe('Published');
    expect(editorWord(null)).toBe('Published');
    expect(editorWord({ days: [{ date: '2020-01-01' }] }, null)).toBe('Draft');
  });
});
