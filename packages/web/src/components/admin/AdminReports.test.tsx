import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createTestQueryClient, renderWithQueryClient } from '../../test-utils';
import AdminReports from './AdminReports';

const toast = vi.fn();
const toastError = vi.fn();
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast, toastError }) }));

const setAdminSearch = vi.fn();
vi.mock('./useAdminSearch', () => ({ useAdminSearch: () => [{}, setAdminSearch] }));

const svc = vi.hoisted(() => ({ fetchAdminReports: vi.fn(), resolveAdminReport: vi.fn() }));
vi.mock('@festie/shared/services/adminReports', () => svc);

const MARKUP = '<img src=x onerror=alert(1)>';
const report = (over: Record<string, unknown> = {}) => ({
  id: 'r1',
  reporterUsername: 'alice',
  reportedUsername: 'bob',
  reportedUserId: 'u2',
  crewId: 'c1',
  crewName: 'Night Owls',
  reason: 'harassment',
  details: MARKUP,
  status: 'open',
  resolutionNote: null,
  createdAt: '2026-11-26T12:00:00.000Z',
  resolvedAt: null,
  festivalId: null,
  setId: null,
  setLabel: '',
  ...over,
});

const render = () => renderWithQueryClient(<AdminReports />, createTestQueryClient({ queries: { gcTime: 0, retry: false } }));

describe('AdminReports', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lists open reports and renders the details as text', async () => {
    svc.fetchAdminReports.mockResolvedValue({ items: [report()], nextCursor: null });
    const { container } = render();
    expect(await screen.findByText('Harassment or bullying')).toBeInTheDocument();
    expect(screen.getByText(MARKUP)).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText(/Reported: bob/)).toBeInTheDocument();
  });

  it('marks the selected status filter with the aqua fill, also while hovered', async () => {
    svc.fetchAdminReports.mockResolvedValue({ items: [], nextCursor: null });
    render();
    const open = screen.getByRole('button', { name: 'Open' });
    const dismissed = screen.getByRole('button', { name: 'Dismissed' });
    expect(open).toHaveClass('bg-accent-aqua/20', 'text-accent-aqua', 'hover:bg-accent-aqua/20');
    expect(open).not.toHaveClass('text-text-primary');
    expect(open).not.toHaveClass('hover:bg-bg-card');
    expect(dismissed).not.toHaveClass('bg-accent-aqua/20');
    await userEvent.click(dismissed);
    expect(dismissed).toHaveClass('bg-accent-aqua/20');
    expect(open).not.toHaveClass('bg-accent-aqua/20');
  });

  it('keeps its heading for screen readers only, because the section title above already shows', async () => {
    svc.fetchAdminReports.mockResolvedValue({ items: [], nextCursor: null });
    render();
    expect(screen.getByRole('heading', { name: 'Member reports' })).toHaveClass('sr-only');
    expect(await screen.findByText('No open reports.')).toBeInTheDocument();
  });

  it('shows a set report with its reason and a link to the set', async () => {
    svc.fetchAdminReports.mockResolvedValue({
      items: [report({ reason: 'wrong_time', reportedUserId: null, crewId: null, crewName: '', festivalId: 'f1', setId: 's1', setLabel: 'Fest - Artist', details: 'starts at 9' })],
      nextCursor: null,
    });
    render();
    expect(await screen.findByText('Wrong time')).toBeInTheDocument();
    expect(screen.getByText(/Set: Fest - Artist/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open set' })).toHaveAttribute('href', 'https://festie.us/set/s1');
    expect(screen.queryByRole('button', { name: /Open Crews/ })).toBeNull();
  });

  it('shows an empty state when nothing is open', async () => {
    svc.fetchAdminReports.mockResolvedValue({ items: [], nextCursor: null });
    render();
    expect(await screen.findByText('No open reports.')).toBeInTheDocument();
  });

  it('resolves a report with its note', async () => {
    svc.fetchAdminReports.mockResolvedValue({ items: [report()], nextCursor: null });
    svc.resolveAdminReport.mockResolvedValue({ id: 'r1', status: 'actioned' });
    render();
    await userEvent.type(await screen.findByLabelText('Resolution note (optional)'), ' removed ');
    await userEvent.click(screen.getByRole('button', { name: /Mark report about bob as actioned/ }));
    expect(svc.resolveAdminReport).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: 'Mark actioned' }));
    await waitFor(() => expect(svc.resolveAdminReport).toHaveBeenCalledWith('r1', 'actioned', 'removed'));
    expect(toast).toHaveBeenCalledWith('Report marked actioned.', 'success');
  });

  it('moves focus to the next report after one is resolved', async () => {
    let resolved = false;
    svc.fetchAdminReports.mockImplementation(async () => ({
      items: resolved ? [report({ id: 'r2', reportedUsername: 'carol' })] : [report(), report({ id: 'r2', reportedUsername: 'carol' })],
      nextCursor: null,
    }));
    svc.resolveAdminReport.mockImplementation(async () => {
      resolved = true;
      return { id: 'r1', status: 'actioned' };
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: /Mark report about bob as actioned/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Mark actioned' }));
    await waitFor(() => expect(document.getElementById('report-r2-title')).toHaveFocus());
  });

  it('moves focus to the heading when the last report is resolved', async () => {
    let resolved = false;
    svc.fetchAdminReports.mockImplementation(async () => ({ items: resolved ? [] : [report()], nextCursor: null }));
    svc.resolveAdminReport.mockImplementation(async () => {
      resolved = true;
      return { id: 'r1', status: 'actioned' };
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: /Mark report about bob as actioned/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Mark actioned' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Member reports' })).toHaveFocus());
  });

  it('refetches the list when a resolve fails', async () => {
    svc.fetchAdminReports.mockResolvedValue({ items: [report()], nextCursor: null });
    svc.resolveAdminReport.mockRejectedValue(new Error('already resolved'));
    render();
    await userEvent.click(await screen.findByRole('button', { name: /Mark report about bob as actioned/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Mark actioned' }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    await waitFor(() => expect(svc.fetchAdminReports).toHaveBeenCalledTimes(2));
  });

  it('loads older reports with the next cursor', async () => {
    svc.fetchAdminReports
      .mockResolvedValueOnce({ items: [report()], nextCursor: 'c2' })
      .mockResolvedValueOnce({ items: [report({ id: 'r2', reportedUsername: 'carol' })], nextCursor: null });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByText(/Reported: carol/)).toBeInTheDocument();
    expect(svc.fetchAdminReports).toHaveBeenLastCalledWith('open', 'c2');
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    expect(screen.getByText(/Reported: carol/).closest('li')).toHaveFocus();
  });

  it('keeps the loaded reports and offers a retry when the next page fails', async () => {
    svc.fetchAdminReports
      .mockResolvedValueOnce({ items: [report()], nextCursor: 'c2' })
      .mockRejectedValueOnce(new Error('boom'));
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/still loaded/);
    expect(screen.getByText(/Reported: bob/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument();
  });

  it('links to the Crews tab', async () => {
    svc.fetchAdminReports.mockResolvedValue({ items: [report()], nextCursor: null });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Open Crews to remove a member' }));
    expect(setAdminSearch).toHaveBeenCalledWith({ tab: 'crews', q: 'Night Owls' });
  });

  it('switches to resolved reports and shows the note without resolve buttons', async () => {
    svc.fetchAdminReports.mockImplementation(async (status: string) => ({
      items: status === 'open' ? [] : [report({ status, resolutionNote: 'removed member', resolvedAt: '2026-11-27T12:00:00.000Z' })],
      nextCursor: null,
    }));
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Actioned' }));
    expect(await screen.findByText(/removed member/)).toBeInTheDocument();
    expect(svc.fetchAdminReports).toHaveBeenLastCalledWith('actioned', null);
    expect(screen.queryByRole('button', { name: /Resolve report/ })).toBeNull();
  });

  it('offers Retry when loading fails', async () => {
    svc.fetchAdminReports.mockRejectedValueOnce(new Error('down')).mockResolvedValue({ items: [], nextCursor: null });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No open reports.')).toBeInTheDocument();
  });
});
