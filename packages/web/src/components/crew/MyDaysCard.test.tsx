import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { useFestivalStore } from '@festie/shared/stores';
import MyDaysCard from './MyDaysCard';

vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const DAYS = [
  { id: 'd0', festivalId: 'f1', date: '2026-11-06', label: 'Friday' },
  { id: 'd1', festivalId: 'f1', date: '2026-11-07', label: 'Saturday' },
];
const setMyDays = vi.fn(() => Promise.resolve('sent' as const));

beforeEach(() => {
  setMyDays.mockClear();
  useFestivalStore.setState({ currentFestival: { id: 'f1' } as never, days: DAYS as never });
  useCrewStore.setState({
    activeCrew: { id: 'c1', festivalId: 'f1' } as never,
    crewDays: [],
    crewDaysLoaded: true,
    setMyDays,
  } as never);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('MyDaysCard', () => {
  it('sets an answer on tap', async () => {
    render(<MyDaysCard currentUserId="u1" />);
    const group = screen.getByRole('group', { name: 'Saturday: are you going?' });
    await userEvent.click(group.querySelectorAll('button')[2]!);
    expect(setMyDays).toHaveBeenCalledWith('c1', 'u1', { days: [{ dayIndex: 1, answer: 'no' }] });
  });

  it('clears the answer on a second tap', async () => {
    useCrewStore.setState({ crewDays: [{ userId: 'u1', dayIndex: 0, answer: 'going' }] } as never);
    render(<MyDaysCard currentUserId="u1" />);
    const going = screen.getAllByRole('button', { name: 'Going' })[0]!;
    expect(going).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(going);
    expect(setMyDays).toHaveBeenCalledWith('c1', 'u1', { days: [] });
  });

  it('takes no answer until the saved days are read, retries a failed read, then keeps the other days', async () => {
    vi.useFakeTimers();
    const saved = [
      { userId: 'u1', dayIndex: 0, answer: 'going' },
      { userId: 'u1', dayIndex: 1, answer: 'no' },
    ];
    const loadCrewDays = vi
      .fn()
      .mockRejectedValueOnce(new Error('Too many requests'))
      .mockImplementation(async () => useCrewStore.setState({ crewDays: saved, crewDaysLoaded: true } as never));
    useCrewStore.setState({ crewDaysLoaded: false, loadCrewDays } as never);
    render(<MyDaysCard currentUserId="u1" />);
    const maybe = screen.getAllByRole('button', { name: 'Maybe' })[0]!;
    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled();
    fireEvent.click(maybe);
    expect(setMyDays).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(loadCrewDays).toHaveBeenCalledTimes(2);
    expect(maybe).toBeEnabled();
    fireEvent.click(maybe);
    expect(setMyDays).toHaveBeenCalledWith('c1', 'u1', {
      days: [
        { dayIndex: 0, answer: 'maybe' },
        { dayIndex: 1, answer: 'no' },
      ],
    });
  });

  it('renders nothing with no festival days', () => {
    useFestivalStore.setState({ days: [] as never });
    const { container } = render(<MyDaysCard currentUserId="u1" />);
    expect(container).toBeEmptyDOMElement();
  });
});
