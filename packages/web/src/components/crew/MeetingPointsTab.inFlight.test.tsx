import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithQueryClient } from '../../test-utils';
import { api } from '@festie/shared';
import MeetingPointsTab from './MeetingPointsTab';

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast: vi.fn(), toastError, toastUndo: vi.fn() }),
}));
vi.mock('./CrewStatus', () => ({ default: () => null }));
vi.mock('./LiveLocationControls', () => ({ default: () => null }));
vi.mock('./CrewMap', () => ({ default: () => null }));
vi.mock('@tanstack/react-router', () => ({
  useSearch: () => ({}),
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
});
