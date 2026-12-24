import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { InboxItem } from '@festie/shared/stores/inboxStore';

const navigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));

const order: string[] = [];
const load = vi.fn(async () => {
  order.push('load');
});
const markAllSeen = vi.fn(async () => {
  order.push('markAllSeen');
});
let state: Record<string, unknown> = {};
vi.mock('@festie/shared/stores/inboxStore', async (orig) => {
  const actual = await orig<typeof import('@festie/shared/stores/inboxStore')>();
  const useInboxStore = Object.assign((sel?: (s: typeof state) => unknown) => (sel ? sel(state) : state), { getState: () => state });
  return { ...actual, useInboxStore };
});
vi.mock('@festie/shared/stores', () => ({
  useCrewStore: { getState: () => ({ activeCrew: null, selectCrew: vi.fn() }) },
  useFestivalStore: { getState: () => ({ festivals: [], loadFestivals: vi.fn(), selectFestival: vi.fn() }) },
}));

import InboxView from './inbox';
import { useFestivalStore } from '@festie/shared/stores/festivalStore';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';

const items: InboxItem[] = [
  {
    id: 'a',
    type: 'set_reminder',
    title: 'Set soon',
    body: 'Starts in 15',
    createdAt: '2026-11-02T10:00:00.000Z',
    data: { setId: 's1' },
  },
  { id: 'b', type: 'crew_news', title: 'Crew news', body: 'Hello', createdAt: '2026-11-01T10:00:00.000Z', data: { festivalId: 'f2' } },
];

function setState(over: Record<string, unknown>) {
  state = {
    items,
    seenAt: '2026-11-02T00:00:00.000Z',
    loaded: true,
    loading: false,
    error: null,
    load,
    markAllSeen,
    ...over,
  };
}

describe('InboxView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    order.length = 0;
    setState({});
  });

  it('renders rows, marks the unread one, and marks all seen after load', async () => {
    render(<InboxView />);
    expect(screen.getByRole('button', { name: /Set soon\. Starts in 15\. .* Unread\./ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Crew news\. Hello\. [^.]*\.$/ })).toBeTruthy();
    await waitFor(() => expect(order).toEqual(['load', 'markAllSeen']));
  });

  it('names the festival on the same meta line as the time and in the row label, without a doubled period', () => {
    setState({
      items: [{ id: 'c', type: 'announcement', title: 'Third', body: 'Bloom.', festivalName: 'EDC Orlando', createdAt: '2026-11-01T10:00:00.000Z', data: { festivalId: 'f1' } }],
    });
    render(<InboxView />);
    expect(screen.getByText(/ · EDC Orlando$/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Third\. Bloom\. [^.]*\. EDC Orlando\.$/ })).toBeTruthy();
  });

  it('leaves the festival out of the meta line and the label when the title names it', () => {
    setState({
      items: [{ id: 'w', type: 'wrap_ready', title: 'EDC Orlando: your wrap is ready', body: 'See it.', festivalName: 'EDC Orlando', createdAt: '2026-11-01T10:00:00.000Z', data: { festivalId: 'f1' } }],
    });
    render(<InboxView />);
    expect(screen.getAllByText(/EDC Orlando/)).toHaveLength(1);
    expect(screen.getByLabelText(/^EDC Orlando: your wrap is ready\. See it\. [^.]*\.$/)).toBeTruthy();
  });

  it('renders a row with no target as plain text, with no button and no chevron', () => {
    setState({
      items: [{ id: 'n', type: 'announcement', title: 'Notice', body: 'Heads up.', createdAt: '2026-11-01T10:00:00.000Z', data: {} }],
    });
    const { container } = render(<InboxView />);
    expect(screen.queryByRole('button', { name: /Notice/ })).toBeNull();
    expect(screen.getByRole('group', { name: /^Notice\. Heads up\./ })).toBeTruthy();
    expect(container.querySelector('li svg')).toBeNull();
  });

  it('gives every row the same three lines: title, body, then time and festival, with a chevron', () => {
    const { container } = render(<InboxView />);
    for (const row of container.querySelectorAll('li > button')) {
      const lines = row.querySelectorAll('.min-w-0 > .block');
      expect(lines).toHaveLength(3);
      expect(lines[0]?.className).toMatch(/font-(semibold|medium)/);
      expect(lines[1]).not.toHaveClass('font-semibold');
      expect(lines[1]).toHaveClass('text-sm');
      expect(row.querySelector('svg')).toBeTruthy();
    }
  });

  it('sits on the page gutter with no inset of its own', () => {
    const { container } = render(<InboxView />);
    expect(container.firstElementChild!.className).not.toMatch(/\bpx-\d/);
  });

  it('opens a set row', () => {
    render(<InboxView />);
    fireEvent.click(screen.getByText('Set soon'));
    expect(navigate).toHaveBeenCalledWith({ to: '/set/s1' });
  });

  it('shows the empty copy', () => {
    setState({ items: [] });
    render(<InboxView />);
    expect(screen.getByText('No notifications yet')).toBeTruthy();
    expect(screen.getByText(/show up here/)).toBeTruthy();
  });

  it('offers a way to the notification settings from the empty state', () => {
    setState({ items: [] });
    render(<InboxView />);
    fireEvent.click(screen.getByRole('button', { name: 'Notification settings' }));
    expect(navigate).toHaveBeenCalledWith({ to: '/account', hash: 'notifications' });
  });

  it('shows the error with retry when there are no items', () => {
    setState({ items: [], error: 'x' });
    render(<InboxView />);
    expect(screen.getByText("Couldn't load your notifications.")).toBeTruthy();
    load.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps the list when an error arrives with items', () => {
    setState({ error: 'x' });
    render(<InboxView />);
    expect(screen.getByText('Showing saved notifications. Reconnect to refresh.')).toBeTruthy();
    expect(screen.getByText('Set soon')).toBeTruthy();
  });

  it('shows skeleton rows, not a spinner, on the first load with nothing saved', () => {
    setState({ items: [], loaded: false, loading: true });
    render(<InboxView />);
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
  });

  it('weights an unread title heavier than a read one', () => {
    render(<InboxView />);
    expect(screen.getByText('Set soon')).toHaveClass('font-semibold');
    expect(screen.getByText('Crew news')).toHaveClass('font-medium');
  });

  it('opens the artist sheet from the artist a notification is about, without opening the set', () => {
    useFestivalStore.setState({
      sets: [{ id: 's1', festivalId: 'f', stageId: 'st', artist: 'Fisher', startTime: '', endTime: '', createdAt: '', updatedAt: '' }],
    });
    render(<InboxView />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Fisher' }));
    expect(useArtistSheetStore.getState().target?.title).toBe('Fisher');
    expect(navigate).not.toHaveBeenCalled();
    useFestivalStore.setState({ sets: [] });
  });

  it('shows no artist line when the set is not loaded', () => {
    render(<InboxView />);
    expect(screen.queryByRole('button', { name: /^Open Fisher/ })).toBeNull();
  });
});
