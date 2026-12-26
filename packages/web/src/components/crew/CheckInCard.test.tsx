import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CHECKIN_COPY } from '@festie/shared/constants';
import { ApiClientError } from '@festie/shared';
import { fmtZonedClock, formatCountdown } from '@festie/shared/utils';

const toast = vi.fn();
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast }) }));

const start = vi.fn();
const done = vi.fn();
let checkin: { dueAt: string; minutes: number } | null = null;
let busy = false;
vi.mock('@festie/shared/hooks', () => ({ useCheckIn: () => ({ checkin, busy, start, done }) }));

import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';
import CheckInCard from './CheckInCard';

describe('CheckInCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    checkin = null;
    busy = false;
    start.mockResolvedValue({ dueAt: '2026-06-06T13:40:00.000Z', minutes: 30 });
    done.mockResolvedValue(true);
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition: (_ok: unknown, fail: () => void) => fail() },
    });
  });

  it('idle shows four duration buttons', () => {
    render(<CheckInCard crewId="c1" />);
    for (const label of ['15 min', '30 min', '1 hour', '2 hours']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }
  });

  it('lays the four presets in one row of equal columns, never 3 and 1', () => {
    render(<CheckInCard crewId="c1" />);
    const row = screen.getByTestId('checkin-presets');
    expect(row).toHaveClass('grid', 'grid-cols-4');
    expect(row.children).toHaveLength(4);
    for (const button of Array.from(row.children)) expect(button).toHaveClass('w-full');
  });

  it('a click on a preset only asks, and Cancel sends nothing', async () => {
    render(<CheckInCard crewId="c1" />);
    fireEvent.click(screen.getByRole('button', { name: '30 min' }));
    expect(await screen.findByRole('dialog', { name: 'Start a 30 min timer?' })).toBeInTheDocument();
    expect(start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(start).not.toHaveBeenCalled();
  });

  it('starts one 30 minute timer after Start, without GPS, and toasts', async () => {
    render(<CheckInCard crewId="c1" />);
    fireEvent.click(screen.getByRole('button', { name: '30 min' }));
    const confirm = await screen.findByRole('button', { name: CHECKIN_COPY.confirmStart });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(start).toHaveBeenCalledWith(30, undefined));
    const clock = fmtZonedClock(Date.parse('2026-06-06T13:40:00.000Z'));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(CHECKIN_COPY.started(clock), 'success'));
    expect(start).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  describe('location warning', () => {
    const share = (crewId: string, paused = false) => {
      useLiveLocationStore.getState().beginShare(crewId, new Date(Date.now() + 3_600_000).toISOString(), false);
      useLiveLocationStore.getState().setSharePaused(paused);
    };
    async function startTimer() {
      render(<CheckInCard crewId="c1" />);
      fireEvent.click(screen.getByRole('button', { name: '30 min' }));
      fireEvent.click(await screen.findByRole('button', { name: CHECKIN_COPY.confirmStart }));
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.any(String), 'success'));
    }
    afterEach(() => useLiveLocationStore.getState().reset());

    it('says that no location was saved', async () => {
      await startTimer();
      expect(toast).toHaveBeenCalledWith(CHECKIN_COPY.noLocation, 'warning');
    });

    it.each([
      ['paused', 'c1', true],
      ['with another crew', 'c2', false],
    ])('still warns while live sharing is %s', async (_when, crewId, paused) => {
      share(crewId, paused);
      await startTimer();
      expect(toast).toHaveBeenCalledWith(CHECKIN_COPY.noLocation, 'warning');
    });

    it('stays quiet while this crew gets the live location', async () => {
      share('c1');
      await startTimer();
      expect(toast).toHaveBeenCalledTimes(1);
    });

    it('stays quiet when the location was saved', async () => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (ok: PositionCallback) =>
            ok({ coords: { latitude: 41.88, longitude: -87.62, accuracy: 5 }, timestamp: Date.now() } as GeolocationPosition),
        },
      });
      await startTimer();
      expect(start).toHaveBeenCalledWith(30, expect.objectContaining({ lat: 41.88 }));
      expect(toast).toHaveBeenCalledTimes(1);
    });
  });

  it('starts without a location when the browser location prompt is never answered', async () => {
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: () => {} } });
    render(<CheckInCard crewId="c1" />);
    fireEvent.click(screen.getByRole('button', { name: '30 min' }));
    const confirm = await screen.findByRole('button', { name: CHECKIN_COPY.confirmStart });
    vi.useFakeTimers();
    try {
      fireEvent.click(confirm);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(start).toHaveBeenCalledWith(30, undefined);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a failed start closes the question and shows the error', async () => {
    start.mockRejectedValue(new ApiClientError('x', 0, undefined, undefined, true));
    render(<CheckInCard crewId="c1" />);
    fireEvent.click(screen.getByRole('button', { name: '30 min' }));
    fireEvent.click(await screen.findByRole('button', { name: CHECKIN_COPY.confirmStart }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.any(String), 'error'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('active state shows the title and the I am OK button', () => {
    checkin = { dueAt: new Date(Date.now() + 15 * 60_000).toISOString(), minutes: 15 };
    render(<CheckInCard crewId="c1" />);
    expect(screen.getByText(/^Check in by /)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: CHECKIN_COPY.okA11y })).toBeInTheDocument();
  });

  it('I am OK keeps the focus while it saves, and a second press sends nothing', () => {
    checkin = { dueAt: new Date(Date.now() + 15 * 60_000).toISOString(), minutes: 15 };
    const { rerender } = render(<CheckInCard crewId="c1" />);
    const ok = screen.getByRole('button', { name: CHECKIN_COPY.okA11y });
    ok.focus();
    busy = true;
    rerender(<CheckInCard crewId="c1" />);
    expect(ok).toHaveAttribute('aria-busy', 'true');
    expect(ok).toBeEnabled();
    expect(ok).toHaveFocus();
    fireEvent.click(ok);
    expect(done).not.toHaveBeenCalled();
  });

  describe('when I am OK goes away', () => {
    const page = () => (
      <>
        <CheckInCard crewId="c1" />
        <input aria-label="Message" />
      </>
    );
    const running = () => ({ dueAt: new Date(Date.now() + 15 * 60_000).toISOString(), minutes: 15 });

    it('the card title takes the focus of the pressed button', async () => {
      checkin = running();
      const { rerender } = render(page());
      await userEvent.click(screen.getByRole('button', { name: CHECKIN_COPY.okA11y }));
      checkin = null;
      rerender(page());
      expect(screen.getByText(CHECKIN_COPY.title)).toHaveFocus();
    });

    it('the focus stays where the person moved it', async () => {
      checkin = running();
      const { rerender } = render(page());
      await userEvent.click(screen.getByRole('button', { name: CHECKIN_COPY.okA11y }));
      await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Hi');
      checkin = null;
      rerender(page());
      expect(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
    });

    it('a timer that ends without a press takes no focus', async () => {
      // A press that failed is no reason either.
      done.mockRejectedValue(new ApiClientError('x', 0, undefined, undefined, true));
      checkin = running();
      const { rerender } = render(page());
      await userEvent.click(screen.getByRole('button', { name: CHECKIN_COPY.okA11y }));
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.any(String), 'error'));
      checkin = null;
      rerender(page());
      expect(document.body).toHaveFocus();
    });
  });

  it('rests the countdown in a hidden tab and catches up on return', () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    const setVisibility = (state: 'visible' | 'hidden') =>
      act(() => {
        visibility.mockReturnValue(state);
        document.dispatchEvent(new Event('visibilitychange'));
      });
    const left = (minutes: number) => CHECKIN_COPY.activeBody(formatCountdown(minutes * 60_000));
    try {
      checkin = { dueAt: new Date(Date.now() + 15 * 60_000).toISOString(), minutes: 15 };
      render(<CheckInCard crewId="c1" />);
      setVisibility('hidden');
      act(() => vi.advanceTimersByTime(5 * 60_000));
      expect(screen.getByText(left(15))).toBeInTheDocument();
      setVisibility('visible');
      expect(screen.getByText(left(10))).toBeInTheDocument();
    } finally {
      visibility.mockRestore();
      vi.useRealTimers();
    }
  });

  it('I am OK after the timer already fired says the crew was alerted', async () => {
    checkin = { dueAt: new Date(Date.now() + 15 * 60_000).toISOString(), minutes: 15 };
    done.mockResolvedValue(false);
    render(<CheckInCard crewId="c1" />);
    fireEvent.click(screen.getByRole('button', { name: CHECKIN_COPY.okA11y }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(CHECKIN_COPY.ended, 'error'));
    expect(toast).not.toHaveBeenCalledWith(CHECKIN_COPY.done, 'success');
  });

  it('a rejected done shows the network message', async () => {
    checkin = { dueAt: new Date(Date.now() + 15 * 60_000).toISOString(), minutes: 15 };
    done.mockRejectedValue(new ApiClientError('x', 0, undefined, undefined, true));
    render(<CheckInCard crewId="c1" />);
    fireEvent.click(screen.getByRole('button', { name: CHECKIN_COPY.okA11y }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.stringContaining('your timer is still running'), 'error'),
    );
  });
});
