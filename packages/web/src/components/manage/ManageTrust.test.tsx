import React from 'react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import { createTestQueryClient, renderWithQueryClient } from '../../test-utils';
import ManageActivity from './ManageActivity';
import ManageInterest from './ManageInterest';

const mockGet = vi.fn();
vi.mock('@festie/shared/services/api', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  api: { get: (...a: unknown[]) => mockGet(...a) },
}));

const render = (node: React.ReactElement) => renderWithQueryClient(node, createTestQueryClient({ queries: { gcTime: 0, retry: false } }));

beforeEach(() => vi.clearAllMocks());

describe('ManageActivity', () => {
  it('names the actor and the action, and reads the organization audit route', async () => {
    mockGet.mockResolvedValue([
      { id: 'a1', action: 'festival.publish_requested', targetType: 'festival', targetId: 'f1', createdAt: '2026-11-02T10:00:00.000Z', actor: 'Alex at Venue A', details: { name: 'Sunset Fest' } },
      { id: 'a2', action: 'festival.published', targetType: 'festival', targetId: 'f1', createdAt: '2026-11-03T10:00:00.000Z', actor: 'Festie support', details: null },
    ]);
    render(<ManageActivity organizationId="org-a" />);
    expect(await screen.findByText('Review requested: Sunset Fest')).toBeInTheDocument();
    expect(screen.getByText(/Alex at Venue A/)).toBeInTheDocument();
    expect(screen.getByText(/Festie support/)).toBeInTheDocument();
    expect(mockGet).toHaveBeenCalledWith('/manage/organizations/org-a/audit');
  });

  it('says so when nothing happened, and offers Retry on a failure', async () => {
    mockGet.mockResolvedValueOnce([]);
    const { unmount } = render(<ManageActivity organizationId="org-a" />);
    expect(await screen.findByText('No activity yet')).toBeInTheDocument();
    unmount();
    mockGet.mockRejectedValueOnce(new Error('boom'));
    render(<ManageActivity organizationId="org-a" />);
    expect(await screen.findByText("Couldn't load the activity")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('uses the shared audit labels, so a generic fallback row reads as words', () => {
    mockGet.mockResolvedValue([
      { id: 'a1', action: 'organization.pending_member_added', targetType: 'organization', targetId: 'o1', createdAt: '2026-11-02T10:00:00.000Z', actor: 'Alex', details: {} },
    ]);
    render(<ManageActivity organizationId="org-a" />);
    return screen.findByText('Organization member invited by email');
  });
});

describe('ManageActivity wording', () => {
  it('says "The latest change" for a single entry', async () => {
    mockGet.mockResolvedValue([{ id: 'a1', action: 'festival.published', targetType: 'festival', targetId: 'f1', createdAt: '2026-11-03T10:00:00.000Z', actor: 'Alex', details: null }]);
    render(<ManageActivity organizationId="org-a" />);
    expect(await screen.findByText(/^The latest change by/)).toBeInTheDocument();
  });
});

describe('ManageInterest', () => {
  const days = [{ sets: [{ id: 's1', artist: 'DJ One' }, { id: 's2', artist: 'DJ Two' }] }];

  it('explains the floor while too few people joined, and shows no counts', async () => {
    mockGet.mockResolvedValue({ available: false, minJoined: 20, minCount: 5, sets: {} });
    render(<ManageInterest festivalId="f1" days={days} />);
    expect(await screen.findByText(/Counts show once 20 people have joined/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(mockGet).toHaveBeenCalledWith('/manage/festivals/f1/engagement');
  });

  it('shows counts by artist, and "fewer than 5" for a hidden one', async () => {
    mockGet.mockResolvedValue({
      available: true,
      minJoined: 20,
      minCount: 5,
      sets: { s1: { picks: 12, reminders: null }, s2: { picks: null, reminders: null }, gone: { picks: 6, reminders: 6 } },
    });
    render(<ManageInterest festivalId="f1" days={days} />);
    expect(await screen.findByText('DJ One')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getAllByText('fewer than 5')).toHaveLength(3);
    expect(screen.getByText('Removed set')).toBeInTheDocument();
    // Most-picked first, hidden counts next, a removed set last.
    const names = screen.getAllByRole('row').slice(1).map((r) => r.querySelector('td')?.textContent);
    expect(names).toEqual(['DJ One', 'DJ Two', 'Removed set']);
  });

  it('breaks a tie by reminders, then title, and shows a clock time', async () => {
    mockGet.mockResolvedValue({
      available: true,
      minJoined: 20,
      minCount: 5,
      sets: { s2: { picks: 8, reminders: 8 }, s1: { picks: 8, reminders: 8 }, s3: { picks: 8, reminders: 9 } },
    });
    render(
      <ManageInterest
        festivalId="f1"
        days={[{ date: '2026-07-04', sets: [{ id: 's1', artist: 'Bravo', startTime: '21:00' }, { id: 's2', artist: 'Alpha' }, { id: 's3', artist: 'Zed' }] }]}
      />,
    );
    expect(await screen.findByText('Zed')).toBeInTheDocument();
    const names = screen.getAllByRole('row').slice(1).map((r) => r.querySelector('td')?.firstChild?.textContent);
    expect(names).toEqual(['Zed', 'Alpha', 'Bravo']);
    expect(screen.getByText(/Jul 4, 2026 · 9:00 PM/)).toBeInTheDocument();
  });

  it('names the stage, so one artist on two stages reads as two sets', async () => {
    mockGet.mockResolvedValue({ available: true, minJoined: 20, minCount: 5, sets: { s1: { picks: 9, reminders: 5 }, s2: { picks: 8, reminders: 5 } } });
    render(
      <ManageInterest
        festivalId="f1"
        days={[{ label: 'Sat', sets: [{ id: 's1', artist: 'DJ', stageId: 'st1', startTime: '21:00' }, { id: 's2', artist: 'DJ', stageId: 'st2', startTime: '21:00' }] }]}
        stages={[{ id: 'st1', name: 'Main' }, { id: 'st2', name: 'Forest' }]}
      />,
    );
    expect(await screen.findByText('Sat · Main · 9:00 PM')).toBeInTheDocument();
    expect(screen.getByText('Sat · Forest · 9:00 PM')).toBeInTheDocument();
  });

  it('caps the table at 20 rows until Show all', async () => {
    const sets = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`x${i}`, { picks: 30 - i, reminders: 6 }]));
    mockGet.mockResolvedValue({ available: true, minJoined: 20, minCount: 5, sets });
    render(<ManageInterest festivalId="f1" days={days} />);
    await screen.findByRole('table');
    expect(screen.getAllByRole('row')).toHaveLength(21);
    await userEvent.click(screen.getByRole('button', { name: 'Show all 25 sets' }));
    expect(screen.getAllByRole('row')).toHaveLength(26);
  });
});

describe('ManageActivity grouping', () => {
  it('groups by day heading and caps the list with Show older', async () => {
    const now = Date.now();
    const entry = (i: number, at: number) => ({ id: `a${i}`, action: 'festival.published', targetType: 'festival', targetId: 'f1', createdAt: new Date(at).toISOString(), actor: 'Alex', details: null });
    mockGet.mockResolvedValue([
      entry(0, now),
      entry(1, now - 86_400_000),
      ...Array.from({ length: 22 }, (_, i) => entry(i + 2, now - (3 + i) * 86_400_000)),
    ]);
    render(<ManageActivity organizationId="org-a" />);
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Yesterday' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(20);
    await userEvent.click(screen.getByRole('button', { name: /^Show older \(4\)/ }));
    expect(screen.getAllByRole('listitem')).toHaveLength(24);
    expect(within(screen.getAllByRole('listitem')[0]!).getByText(/Alex · /)).toBeInTheDocument();
  });
});

describe('ManageActivity paging', () => {
  it('moves focus to the first newly shown row and says when the server cap hides older changes', async () => {
    const entries = Array.from({ length: 50 }, (_, i) => ({
      id: `a${i}`, action: 'festival.published', targetType: 'festival', targetId: 'f1', createdAt: '2026-11-03T10:00:00.000Z', actor: 'Festie support', details: { name: `Fest ${i}` },
    }));
    mockGet.mockResolvedValue(entries);
    render(<ManageActivity organizationId="org-a" />);
    expect(await screen.findByText(/Older changes are not listed here/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Show older/ }));
    expect(screen.getByText('Festival published: Fest 20').closest('li')).toHaveFocus();
  });
});
