import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SetDeepLink from './set';

const mockNavigate = vi.fn();
const mockToast = vi.fn();
const mockSetDetailSet = vi.fn();
const mockApiGet = vi.fn();
const params = { setId: 's1' };
const festivalState = {
  festivals: [{ id: 'f1' }],
  sets: [] as Array<{ id: string }>,
  currentFestivalId: 'f1',
  currentFestival: null as { id: string } | null,
  days: [] as unknown[],
  isLoading: false,
  loadFestivals: vi.fn(),
  selectFestival: vi.fn(),
};

vi.mock('@tanstack/react-router', () => ({
  useParams: () => params,
  useNavigate: () => mockNavigate,
}));
vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast: mockToast }) }));
vi.mock('@festie/shared/stores', () => ({ useFestivalStore: { getState: () => festivalState } }));
vi.mock('@festie/shared/stores/uiStore', () => ({
  useUIStore: { getState: () => ({ setDetailSet: mockSetDetailSet }) },
}));
// The real ensureSetFestivalLoaded runs, on this lookup and this store.
vi.mock('@festie/shared/services/ratings', () => ({ locateSet: (...a: unknown[]) => mockApiGet(...a) }));
vi.mock('@festie/shared/stores/festivalDataStore', () => ({ useFestivalDataStore: { getState: () => festivalState } }));
vi.mock('../components/ui/EmptyState', () => ({
  default: ({ title, description, cta, secondaryCta }: { title: string; description?: string; cta?: { label: string; onClick: () => void }; secondaryCta?: { label: string; onClick: () => void } }) => (
    <div>
      <h1>{title}</h1>
      <p>{description}</p>
      {cta && <button onClick={cta.onClick}>{cta.label}</button>}
      {secondaryCta && <button onClick={secondaryCta.onClick}>{secondaryCta.label}</button>}
    </div>
  ),
}));
vi.mock('../components/ui/skeletons/CardsSkeleton', () => ({ default: () => null }));
const mockShare = vi.hoisted(() => ({
  shareFestivalList: vi.fn((load: () => Promise<void>) => load()),
  shareSelect: vi.fn((select: (id: string) => Promise<void>, id: string) => select(id)),
}));
vi.mock('../hooks/useFestivalLoader', () => mockShare);

describe('SetDeepLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    params.setId = 's1';
    festivalState.sets = [];
    festivalState.currentFestival = null;
    festivalState.days = [];
    festivalState.isLoading = false;
    festivalState.festivals = [{ id: 'f1' }];
    festivalState.currentFestivalId = 'f1';
    festivalState.loadFestivals.mockResolvedValue(undefined);
    festivalState.selectFestival.mockResolvedValue(undefined);
  });

  it('toasts and redirects home when the set cannot be found', async () => {
    mockApiGet.mockRejectedValue({ status: 404 });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<SetDeepLink />);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/', replace: true }));
    expect(mockToast).toHaveBeenCalledWith('That set link is no longer available.', 'info');
  });

  it('shows an offline message with retry, and does not redirect, on a network error', async () => {
    mockApiGet.mockRejectedValueOnce({ isNetworkError: true, status: 0 });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<SetDeepLink />);
    expect(await screen.findByText(/You're offline/)).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockToast).not.toHaveBeenCalled();

    festivalState.sets = [{ id: 's1' }];
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/', replace: true }));
    expect(mockSetDetailSet).toHaveBeenCalledWith({ id: 's1' });
  });

  it('resolves a new set id after a failure on the previous one', async () => {
    mockApiGet.mockRejectedValueOnce({ isNetworkError: true, status: 0 });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { rerender } = render(<SetDeepLink />);
    expect(await screen.findByText(/You're offline/)).toBeInTheDocument();

    festivalState.sets = [{ id: 's2' }];
    params.setId = 's2';
    rerender(<SetDeepLink />);
    await waitFor(() => expect(mockSetDetailSet).toHaveBeenCalledWith({ id: 's2' }));
    expect(screen.queryByText(/You're offline/)).not.toBeInTheDocument();
  });

  it('offers a retry, and does not call the set gone, on a 5xx', async () => {
    mockApiGet.mockRejectedValueOnce({ status: 503 });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<SetDeepLink />);
    expect(await screen.findByText("Couldn't open this set")).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockToast).not.toHaveBeenCalled();
    // Focus moves to the message, and Back to schedule is an escape.
    const alert = screen.getByText("Couldn't open this set").closest('[tabindex="-1"]');
    await waitFor(() => expect(alert).toHaveFocus());
    // The global focus ring skips focus sinks; an outline utility class does not beat it.
    expect(alert).toHaveAttribute('data-focus-sink');
    await userEvent.click(screen.getByRole('button', { name: 'Back to schedule' }));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/', replace: true });
  });

  it('opens the set without a toast when it is already in the store', async () => {
    festivalState.sets = [{ id: 's1' }];
    render(<SetDeepLink />);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/', replace: true }));
    expect(mockSetDetailSet).toHaveBeenCalledWith({ id: 's1' });
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('waits for the festival load when the store already points at it but has not finished loading', async () => {
    // selectFestival sets currentFestivalId before the festival arrives, so the id alone proves nothing.
    festivalState.isLoading = true;
    mockApiGet.mockResolvedValue({ festivalId: 'f1' });
    festivalState.selectFestival.mockImplementation(async () => {
      festivalState.sets = [{ id: 's1' }];
    });
    render(<SetDeepLink />);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/', replace: true }));
    expect(festivalState.selectFestival).toHaveBeenCalledWith('f1');
    expect(mockSetDetailSet).toHaveBeenCalledWith({ id: 's1' });
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('does not reload a festival that is already loaded', async () => {
    festivalState.currentFestival = { id: 'f1' };
    festivalState.days = [{}];
    mockApiGet.mockResolvedValue({ festivalId: 'f1' });
    render(<SetDeepLink />);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/', replace: true }));
    expect(festivalState.selectFestival).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith('That set link is no longer available.', 'info');
  });

  it('asks for the festival list through the shared load, not its own request', async () => {
    festivalState.festivals = [];
    mockApiGet.mockRejectedValue({ status: 404 });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<SetDeepLink />);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/', replace: true }));
    expect(mockShare.shareFestivalList).toHaveBeenCalledWith(festivalState.loadFestivals);
  });

  it('selects the festival of the set through the shared select', async () => {
    mockApiGet.mockResolvedValue({ festivalId: 'f2' });
    festivalState.selectFestival.mockImplementation(async () => {
      festivalState.sets = [{ id: 's1' }];
    });
    render(<SetDeepLink />);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/', replace: true }));
    expect(mockShare.shareSelect).toHaveBeenCalledWith(festivalState.selectFestival, 'f2');
  });

  describe('when the set opens no festival', () => {
    const day = (id: string) => ({ id, name: id, startDate: '2027-03-01', endDate: '2027-03-02' });

    it('opens the default festival as the route unmounts, since the shell left the choice to it', async () => {
      festivalState.currentFestivalId = null as unknown as string;
      festivalState.festivals = [day('f1'), day('f2')];
      mockApiGet.mockRejectedValue({ status: 404 });
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const view = render(<SetDeepLink />);
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/', replace: true }));
      expect(festivalState.selectFestival).not.toHaveBeenCalled();
      view.unmount();
      expect(festivalState.selectFestival).toHaveBeenCalledTimes(1);
      expect(festivalState.selectFestival).toHaveBeenCalledWith(expect.stringMatching(/^f[12]$/));
    });

    it('leaves a festival that is already chosen alone', async () => {
      festivalState.festivals = [day('f1'), day('f2')];
      mockApiGet.mockRejectedValue({ status: 404 });
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const view = render(<SetDeepLink />);
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/', replace: true }));
      view.unmount();
      expect(festivalState.selectFestival).not.toHaveBeenCalled();
    });
  });
});
