import { describe, it, expect, vi } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { renderWithQueryClient } from '../../test-utils';

const { apiGet } = vi.hoisted(() => ({ apiGet: vi.fn() }));

vi.mock('@festie/shared', async () => {
  const actual = await vi.importActual<typeof import('@festie/shared')>('@festie/shared');
  return { ...actual, api: { ...actual.api, get: apiGet } };
});

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));

import ActivityTab from './ActivityTab';

function renderTab() {
  return renderWithQueryClient(<ActivityTab crewId="c1" />);
}

const row = (id: string, type: string, detail: string | null = null) => ({
  id,
  crew_id: 'c1',
  user_id: 'u1',
  username: 'sam',
  type,
  detail,
  created_at: new Date().toISOString(),
});

const offlineError = () =>
  Object.assign(new Error('Failed to fetch'), { name: 'ApiClientError', status: 0, isNetworkError: true });
const serverError = () => Object.assign(new Error('upstream exploded'), { name: 'ApiClientError', status: 503 });
const OFFLINE_COPY = "You're offline. Check your connection and try again.";
const SERVER_COPY = 'Something went wrong on our side. Try again in a minute.';

describe('ActivityTab', () => {
  it('renders exactly one loading status while the first page loads', () => {
    apiGet.mockReturnValue(new Promise(() => {}));
    renderTab();
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveAccessibleName('Loading');
  });

  it('says the device is offline when the load fails offline', async () => {
    apiGet.mockRejectedValue(offlineError());
    renderTab();
    expect(await screen.findByText("Couldn't load activity")).toBeInTheDocument();
    expect(screen.getByText(OFFLINE_COPY)).toBeInTheDocument();
  });

  it('says the server failed when the load fails with a 5xx', async () => {
    apiGet.mockRejectedValue(serverError());
    renderTab();
    expect(await screen.findByText(SERVER_COPY)).toBeInTheDocument();
    expect(screen.queryByText(/upstream exploded/)).not.toBeInTheDocument();
  });

  it('renders entries from the { items, nextCursor } page the server returns', async () => {
    apiGet.mockResolvedValue({
      items: [
        {
          id: 'a1',
          crew_id: 'c1',
          user_id: 'u1',
          username: 'sam',
          type: 'expense-settled',
          detail: '$12.00 to Alex',
          created_at: new Date().toISOString(),
        },
      ],
      nextCursor: null,
    });
    renderTab();
    expect(await screen.findByText('sam', { selector: 'span.font-semibold' })).toBeInTheDocument();
    expect(screen.getByText(/settled up/)).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Crew activity' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('shows the date for an event older than a week', async () => {
    const created = new Date(2025, 10, 6, 12).toISOString();
    apiGet.mockResolvedValue({ items: [{ ...row('a1', 'member-joined'), created_at: created }], nextCursor: null });
    renderTab();
    expect(await screen.findByText('Nov 6, 2025')).toBeInTheDocument();
  });

  it('prints the actor fallback when a row has no username', async () => {
    apiGet.mockResolvedValue({ items: [{ ...row('a1', 'expense-settled', '$3.00 to Sam'), username: '' }], nextCursor: null });
    renderTab();
    expect(await screen.findByText('Someone', { selector: 'span.font-semibold' })).toBeInTheDocument();
  });

  it('shows the empty state when items is empty', async () => {
    apiGet.mockResolvedValue({ items: [], nextCursor: null });
    renderTab();
    expect(await screen.findByText('No activity yet')).toBeInTheDocument();
  });

  it('hides poll-voted rows', async () => {
    apiGet.mockResolvedValue({ items: [row('a1', 'poll-voted'), row('a2', 'expense-settled', '$12.00 to Sam')], nextCursor: null });
    renderTab();
    expect(await screen.findByText(/\$12\.00 to Sam/)).toBeInTheDocument();
    expect(screen.getAllByText('sam', { selector: 'span.font-semibold' })).toHaveLength(1);
  });

  it('Show older requests ?cursor= and appends the next page', async () => {
    apiGet.mockReset();
    apiGet
      .mockResolvedValueOnce({ items: [row('a1', 'expense-settled', '$1.00 to Sam')], nextCursor: 'c1' })
      .mockResolvedValueOnce({ items: [row('a2', 'expense-settled', '$2.00 to Sam')], nextCursor: null });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Show older' }));
    expect(await screen.findByText(/\$2\.00 to Sam/)).toBeInTheDocument();
    expect(apiGet).toHaveBeenLastCalledWith('/crews/c1/activity?cursor=c1');
    expect(screen.getByText(/\$1\.00 to Sam/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
  });
});
