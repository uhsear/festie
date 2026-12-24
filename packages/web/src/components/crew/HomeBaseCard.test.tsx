import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useCrewStore } from '@festie/shared/stores';

const { toastMock } = vi.hoisted(() => ({ toastMock: vi.fn() }));
const updateHomeBase = vi.fn();

vi.mock('@festie/shared', async () => {
  const { formatTimeOrRaw } = await vi.importActual<typeof import('@festie/shared/utils')>('@festie/shared/utils');
  return {
    formatTimeOrRaw,
    writeOutcomeMessage: (_o: string, m: string) => m,
  };
});

vi.mock('@tanstack/react-query', () => ({
  useMutation: ({
    mutationFn,
    onSuccess,
  }: {
    mutationFn: (p: unknown) => Promise<unknown>;
    onSuccess: (result: unknown, p: unknown) => void;
  }) => ({
    mutate: (p: unknown) => void mutationFn(p).then((result) => onSuccess(result, p)),
    isPending: false,
  }),
}));

vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: toastMock, toastError: vi.fn() }) }));

import HomeBaseCard from './HomeBaseCard';

function renderCard(currentTime: string) {
  return render(<HomeBaseCard crewId="c1" currentLocation="Camp" currentTime={currentTime} isOwner />);
}

describe('HomeBaseCard', () => {
  beforeEach(() => {
    updateHomeBase.mockReset();
    updateHomeBase.mockResolvedValue('sent');
    toastMock.mockClear();
    useCrewStore.setState({ updateHomeBase });
  });

  it('shows an HH:MM time as 12-hour', () => {
    renderCard('18:00');
    expect(screen.getByText('6:00 PM')).toBeInTheDocument();
  });

  it('lets a long unbroken time shrink instead of overflowing the card', () => {
    const long = 'T'.repeat(100);
    renderCard(long);
    const time = screen.getByText(long);
    expect(time).toHaveClass('truncate');
    expect(time.parentElement).toHaveClass('max-w-[50%]');
  });

  it('never lets the time shrink when the location is long', () => {
    render(<HomeBaseCard crewId="c1" currentLocation={'H'.repeat(200)} currentTime="18:00" isOwner />);
    expect(screen.getByText('6:00 PM').parentElement).toHaveClass('flex-shrink-0');
  });

  it('shows a legacy free-text time as typed and keeps it when saved untouched', async () => {
    const user = userEvent.setup();
    renderCard('6:00 PM');
    expect(screen.getByText('6:00 PM')).toBeInTheDocument();

    await user.click(screen.getByRole('button'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(updateHomeBase).toHaveBeenCalledWith('c1', { location: 'Camp', time: '6:00 PM', planB: null });
  });

  it('labels the optional meet time while editing', async () => {
    const user = userEvent.setup();
    renderCard('18:00');
    await user.click(screen.getByRole('button'));
    expect(screen.getByText('Meet at (optional)')).toBeVisible();
  });

  it('lets the owner remove Home Base', async () => {
    const user = userEvent.setup();
    renderCard('18:00');

    await user.click(screen.getByRole('button'));
    await user.click(screen.getByRole('button', { name: 'Remove Home Base' }));

    expect(updateHomeBase).toHaveBeenCalledWith('c1', { location: null, time: null, planB: null });
  });

  it('clears a saved HH:MM time when the field is emptied', async () => {
    const user = userEvent.setup();
    renderCard('18:00');

    await user.click(screen.getByRole('button'));
    await user.clear(screen.getByLabelText('Meet at (optional)'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(updateHomeBase).toHaveBeenCalledWith('c1', { location: 'Camp', time: null, planB: null });
  });

  it('says a save made offline is queued, not sent', async () => {
    const user = userEvent.setup();
    updateHomeBase.mockResolvedValue('queued');
    renderCard('18:00');
    await user.click(screen.getByRole('button'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(toastMock).toHaveBeenCalledWith('Home Base updated', 'info');
  });

  it('renders a readable non-interactive card for members', () => {
    render(<HomeBaseCard crewId="c1" currentLocation="Ferris wheel" currentTime="18:00" isOwner={false} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Home Base:')).toBeInTheDocument();
    expect(screen.getByText('Ferris wheel')).toBeInTheDocument();
  });

  it('sends a trimmed Plan B on save', async () => {
    const user = userEvent.setup();
    renderCard('18:00');
    await user.click(screen.getByRole('button'));
    await user.type(screen.getByLabelText('Plan B (optional)'), '  Top of the hour ');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(updateHomeBase).toHaveBeenCalledWith('c1', { location: 'Camp', time: '18:00', planB: 'Top of the hour' });
  });

  it('shows members the Plan B line', () => {
    useCrewStore.setState({ activeCrew: { id: 'c1', homeBasePlanB: 'Top of the hour' } as never });
    render(<HomeBaseCard crewId="c1" currentLocation="Ferris wheel" currentTime={null} isOwner={false} />);
    expect(screen.getByText('If we lose each other: Top of the hour')).toBeInTheDocument();
    useCrewStore.setState({ activeCrew: null });
  });

  it('renders an enabled button for owners', () => {
    render(<HomeBaseCard crewId="c1" currentLocation="Ferris wheel" currentTime={null} isOwner />);
    expect(screen.getByRole('button')).toBeEnabled();
  });

  it('saves when Enter is pressed in a field', async () => {
    const user = userEvent.setup();
    renderCard('18:00');
    await user.click(screen.getByRole('button'));
    await user.keyboard('{Enter}');
    expect(updateHomeBase).toHaveBeenCalledTimes(1);
    expect(updateHomeBase).toHaveBeenCalledWith('c1', { location: 'Camp', time: '18:00', planB: null });
  });

  it('sends only the remove payload from Remove Home Base', async () => {
    const user = userEvent.setup();
    renderCard('18:00');
    await user.click(screen.getByRole('button'));
    await user.click(screen.getByRole('button', { name: 'Remove Home Base' }));
    expect(updateHomeBase.mock.calls).toEqual([['c1', { location: null, time: null, planB: null }]]);
  });

  it('draws the empty card as a button, not a dashed frame', () => {
    render(<HomeBaseCard crewId="c1" currentLocation={null} currentTime={null} isOwner />);
    expect(screen.getByRole('button', { name: 'Set Home Base' })).not.toHaveClass('border-dashed');
  });

  it('heads the editor Set without a Home Base and Edit with one', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<HomeBaseCard crewId="c1" currentLocation={null} currentTime={null} isOwner />);
    await user.click(screen.getByRole('button'));
    expect(screen.getByRole('heading', { name: 'Set Home Base' })).toBeInTheDocument();
    unmount();
    render(<HomeBaseCard crewId="c1" currentLocation="Camp" currentTime={null} isOwner />);
    await user.click(screen.getByRole('button'));
    expect(screen.getByRole('heading', { name: 'Edit Home Base' })).toBeInTheDocument();
  });

  it('returns focus to the empty button when the editor closes', async () => {
    const user = userEvent.setup();
    render(<HomeBaseCard crewId="c1" currentLocation={null} currentTime={null} isOwner />);
    await user.click(screen.getByRole('button', { name: 'Set Home Base' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Set Home Base' })).toHaveFocus();
  });
});
