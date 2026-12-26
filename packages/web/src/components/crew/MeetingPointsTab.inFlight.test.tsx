import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { createTestQueryClient, renderWithQueryClient } from '../../test-utils';
import { api } from '@festie/shared';
import { STATUS_ROW_COPY } from '@festie/shared/constants/statusRowCopy';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { manageSavedCrewData } from '../../lib/queryPersist';
import MeetingPointsTab from './MeetingPointsTab';

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast: vi.fn(), toastError, toastUndo: vi.fn() }),
}));
vi.mock('./CrewStatus', () => ({ default: () => null }));
vi.mock('./LiveLocationControls', () => ({ default: () => null }));
vi.mock('./crew-map/PlainMap',() => ({ default: () => null }));
vi.mock('@tanstack/react-router', () => ({
  useSearch: () => ({}),
  useLocation: () => ({ state: {} }),
  useNavigate: () => vi.fn(),
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}));

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const serverPoint = (id: string, label: string) => ({
  id,
  crew_id: 'c1',
  created_by: 'u1',
  label,
  location: 'North gate',
  type: 'during',
  meet_at: null,
  stage_reference: null,
  latitude: null,
  longitude: null,
  recurs_daily: false,
  active: true,
  created_at: '2026-06-01T00:00:00Z',
});

beforeEach(() => {
  vi.restoreAllMocks();
  toastError.mockClear();
  Element.prototype.scrollIntoView = vi.fn();
  vi.spyOn(api, 'get').mockResolvedValue({ meetingPoints: [] } as never);
});

/** The active list holds `point`; the past list stays empty. */
const serve = (point: ReturnType<typeof serverPoint>) =>
  vi
    .mocked(api.get)
    .mockImplementation(async (path: string) => ({ meetingPoints: path.endsWith('/past') ? [] : [point] }) as never);

async function openFormAndFill(label: string) {
  fireEvent.click(await screen.findByRole('button', { name: /Add meeting point/ }));
  fireEvent.change(screen.getByLabelText('Label'), { target: { value: label } });
  fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'North gate' } });
  fireEvent.submit(screen.getByLabelText('Label').closest('form')!);
}

describe('MeetingPointsTab create in flight', () => {
  it('shows the point and closes the form before the POST answers, then settles with the answer', async () => {
    const post = deferred<unknown>();
    vi.spyOn(api, 'post').mockReturnValueOnce(post.promise as never);
    renderWithQueryClient(<MeetingPointsTab crewId="c1" currentUserId="u1" isOwner />);
    await openFormAndFill('Gate');

    expect(await screen.findByText('Gate')).toBeInTheDocument();
    expect(screen.queryByLabelText('Label')).not.toBeInTheDocument();
    expect(screen.queryByText('Not sent yet')).not.toBeInTheDocument();

    await act(async () => post.resolve({ meetingPoint: serverPoint('mp-real', 'Gate') }));
    await waitFor(() => expect(screen.getAllByText('Gate')).toHaveLength(1));
  });

  it('removes the point, reports the error and hands the typed form back when the POST fails', async () => {
    const post = deferred<unknown>();
    vi.spyOn(api, 'post').mockReturnValueOnce(post.promise as never);
    renderWithQueryClient(<MeetingPointsTab crewId="c1" currentUserId="u1" isOwner />);
    await openFormAndFill('Gate');
    await screen.findByText('Gate');

    await act(async () => post.reject(new Error('boom')));

    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(screen.getByLabelText('Label')).toHaveValue('Gate');
    expect(screen.getByLabelText('Location')).toHaveValue('North gate');
  });

  it('hands a failed point back as a new one, not as the values of the row opened meanwhile', async () => {
    serve(serverPoint('m1', 'Tent'));
    const post = deferred<unknown>();
    vi.spyOn(api, 'post').mockReturnValueOnce(post.promise as never);
    renderWithQueryClient(<MeetingPointsTab crewId="c1" currentUserId="u1" isOwner />);
    await screen.findByText('Tent');
    await openFormAndFill('Gate');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit meeting point Tent' }));
    expect(screen.getByLabelText('Label')).toHaveValue('Tent');

    await act(async () => post.reject(new Error('boom')));

    await waitFor(() => expect(screen.getByLabelText('Label')).toHaveValue('Gate'));
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
  });
});

describe('MeetingPointsTab edit saved offline', () => {
  it('shows the new values, says they are not sent yet, and offers no second edit', async () => {
    serve(serverPoint('m1', 'Old'));
    const put = vi.spyOn(api, 'put').mockResolvedValue({ label: 'New', _optimistic: true } as never);
    renderWithQueryClient(<MeetingPointsTab crewId="c1" currentUserId="u1" isOwner />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit meeting point Old' }));
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'New' } });
    fireEvent.submit(screen.getByLabelText('Label').closest('form')!);

    expect(await screen.findByText('New')).toBeInTheDocument();
    expect(put.mock.calls[0]![1]).toEqual({ label: 'New' });
    expect(screen.queryByText('Old')).not.toBeInTheDocument();
    expect(screen.getByText('North gate')).toBeInTheDocument();
    expect(screen.getByText('Not sent yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Edit meeting point/ })).not.toBeInTheDocument();
    // A refetch would put the old values back while the edit waits.
    expect(api.get).toHaveBeenCalledTimes(2);
    // The Edit button is gone, so focus goes to its row.
    await waitFor(() => expect(document.getElementById('meeting-point-m1')).toHaveFocus());
  });

  it('keeps focus on the row when the frame runs before the row has lost its Edit button', async () => {
    serve(serverPoint('m1', 'Old'));
    vi.spyOn(api, 'put').mockResolvedValue({ label: 'New', _optimistic: true } as never);
    renderWithQueryClient(<MeetingPointsTab crewId="c1" currentUserId="u1" isOwner />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit meeting point Old' }));
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'New' } });
    // Opening the form focuses its first field in a real frame; let it run before the mock takes over.
    await waitFor(() => expect(screen.getByLabelText('Label')).toHaveFocus());
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => {
      run(0);
      return 0;
    });
    fireEvent.submit(screen.getByLabelText('Label').closest('form')!);

    expect(await screen.findByText('Not sent yet')).toBeInTheDocument();
    expect(document.getElementById('meeting-point-m1')).toHaveFocus();
  });
});

describe('MeetingPointsTab with downloaded points and no earlier visit', () => {
  beforeEach(() => useCrewStore.setState({ meetingPoints: [serverPoint('m1', 'Totem')] }));
  afterEach(() => {
    onlineManager.setOnline(true);
    useCrewStore.setState({ meetingPoints: [] });
  });

  it('shows them offline', () => {
    onlineManager.setOnline(false);
    renderWithQueryClient(<MeetingPointsTab crewId="c1" currentUserId="u1" isOwner />);
    expect(screen.getByText('Totem')).toBeInTheDocument();
    expect(screen.queryByText("You're offline")).not.toBeInTheDocument();
  });

  it('keeps showing them when the request fails', async () => {
    vi.mocked(api.get).mockRejectedValue(new Error('no route'));
    renderWithQueryClient(<MeetingPointsTab crewId="c1" currentUserId="u1" isOwner />);
    expect(await screen.findByText(STATUS_ROW_COPY.staleRefresh)).toBeInTheDocument();
    expect(screen.getByText('Totem')).toBeInTheDocument();
  });

  it('replaces them with the server list when online', async () => {
    serve(serverPoint('m2', 'Ferris wheel'));
    renderWithQueryClient(<MeetingPointsTab crewId="c1" currentUserId="u1" isOwner />);
    expect(await screen.findByText('Ferris wheel')).toBeInTheDocument();
    expect(screen.queryByText('Totem')).not.toBeInTheDocument();
  });

  it('shows newer downloaded points offline instead of the list saved at the last visit', async () => {
    const qc = createTestQueryClient();
    const stop = manageSavedCrewData(qc);
    useCrewStore.setState({ activeCrew: { id: 'c1' } as never });
    qc.setQueryData(['meeting-points', 'c1'], [serverPoint('m1', 'Totem')]);
    serve(serverPoint('m2', 'Ferris wheel'));
    await useCrewStore.getState().loadMeetingPoints('c1');
    onlineManager.setOnline(false);
    renderWithQueryClient(<MeetingPointsTab crewId="c1" currentUserId="u1" isOwner />, qc);
    expect(screen.getByText('Ferris wheel')).toBeInTheDocument();
    expect(screen.queryByText('Totem')).not.toBeInTheDocument();
    stop();
    useCrewStore.setState({ activeCrew: null });
  });

  it('does not show the points of another crew', () => {
    onlineManager.setOnline(false);
    renderWithQueryClient(<MeetingPointsTab crewId="c2" currentUserId="u1" isOwner />);
    expect(screen.getByText("You're offline")).toBeInTheDocument();
    expect(screen.queryByText('Totem')).not.toBeInTheDocument();
  });
});
