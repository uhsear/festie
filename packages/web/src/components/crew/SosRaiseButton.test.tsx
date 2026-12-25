import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('lucide-react', () => {
  const Icon = () => <span data-testid="icon" />;
  return { AlertCircle: Icon, X: Icon, Loader: Icon };
});

const { raiseSosSpy, updateSosLocationSpy } = vi.hoisted(() => ({ raiseSosSpy: vi.fn(), updateSosLocationSpy: vi.fn() }));
vi.mock('@festie/shared', () => ({
  raiseSos: raiseSosSpy,
  updateSosLocation: updateSosLocationSpy,
  // Same copy as services/sos.ts for the two cases under test.
  sosErrorMessage: (err: { status?: number }) =>
    err.status === 429
      ? 'This SOS was NOT sent. Wait 10 seconds, then send it again.'
      : 'No signal — we cannot tell if your SOS was sent. Use your phone or radio to reach your crew directly.',
}));

const { toastSpy, removeToastSpy } = vi.hoisted(() => ({ toastSpy: vi.fn(), removeToastSpy: vi.fn() }));
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: toastSpy, removeToast: removeToastSpy }) }));

import { SOS_CONTROL } from '@festie/shared/constants';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { useFestivalStore } from '@festie/shared/stores/festivalStore';
import SosRaiseButton from './SosRaiseButton';

beforeEach(() => {
  vi.clearAllMocks();
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  // No fix: the error callback fires so the raise goes out without a position.
  Object.defineProperty(global.navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: vi.fn((_ok: PositionCallback, err?: PositionErrorCallback) =>
        err?.({ code: 1 } as GeolocationPositionError),
      ),
    },
  });
});

// Pointer clicks only explain the hold, so tests open the dialog the way a keyboard user does.
async function openWithKeyboard(user: ReturnType<typeof userEvent.setup>) {
  screen.getByRole('button', { name: 'Send SOS' }).focus();
  await user.keyboard('{Enter}');
}

describe('SosRaiseButton', () => {
  it('opens the confirm dialog from the keyboard with Enter and with Space', async () => {
    const user = userEvent.setup();
    render(<SosRaiseButton crewId="c1" />);
    const control = screen.getByRole('button', { name: 'Send SOS' });
    expect(control).toHaveAccessibleDescription(SOS_CONTROL.hint);

    await user.tab();
    expect(control).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(raiseSosSpy).not.toHaveBeenCalled();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.keyboard(' ');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('leaves the crew name off Send on a window of 360px or less, and keeps it in the title', async () => {
    const crew = { id: 'c1', name: 'The Extremely Long Crew Name That Fills Fifty Sign' };
    useCrewStore.setState({ activeCrew: crew } as never);
    onTestFinished(() => void useCrewStore.setState({ activeCrew: null }));
    const wide = window.matchMedia;
    const user = userEvent.setup();
    const { unmount } = render(<SosRaiseButton crewId="c1" />);
    await openWithKeyboard(user);
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: `Send SOS to ${crew.name}` })).toBeInTheDocument();
    unmount();

    window.matchMedia = ((q: string) => ({ ...wide(q), matches: q === '(max-width: 22.5rem)' })) as typeof window.matchMedia;
    render(<SosRaiseButton crewId="c1" />);
    await openWithKeyboard(user);
    const dialog = screen.getByRole('dialog', { name: `Send an SOS to ${crew.name}?` });
    expect(within(dialog).getByRole('button', { name: 'Send SOS' })).toBeInTheDocument();
  });

  it('opens the dialog only after a one second pointer hold', () => {
    vi.useFakeTimers();
    try {
      render(<SosRaiseButton crewId="c1" />);
      const control = screen.getByRole('button', { name: 'Send SOS' });

      fireEvent.pointerDown(control, { button: 0, pointerType: 'touch' });
      act(() => void vi.advanceTimersByTime(SOS_CONTROL.holdMs - 100));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      fireEvent.pointerUp(control);
      act(() => void vi.advanceTimersByTime(500));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      fireEvent.pointerDown(control, { button: 0, pointerType: 'touch' });
      act(() => void vi.advanceTimersByTime(SOS_CONTROL.holdMs));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('explains the hold after a short tap and does not open the dialog', () => {
    render(<SosRaiseButton crewId="c1" />);
    const control = screen.getByRole('button', { name: 'Send SOS' });
    fireEvent.pointerDown(control, { button: 0, pointerType: 'touch' });
    fireEvent.pointerUp(control);
    fireEvent.click(control, { detail: 1 });
    expect(screen.getByRole('status')).toHaveTextContent('Hold to send SOS');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // Above the bottom bar on phones and tablets, below the header from lg: the other side is off the screen.
    expect(screen.getByRole('status')).toHaveClass('bottom-full', 'lg:bottom-auto', 'lg:top-full');
  });

  it('beats three times while a friend needs help, then stands still, and never beats with Reduce Motion', () => {
    const theme = readFileSync(resolve(process.cwd(), 'src/styles/theme.css'), 'utf8');
    expect(theme).toMatch(/@utility sos-fab-alerting \{\s*animation: sos-fab-pulse 700ms var\(--ease-out\) 3;\s*\}/);
    expect(theme).toMatch(/@utility sos-fab-static-ring \{\s*box-shadow: 0 0 0 3px [^;]+;\s*\}/);
    // Tailwind writes a rule only for a name that stands whole in the source, between spaces or quotes.
    const source = readFileSync(resolve(process.cwd(), 'src/components/crew/SosRaiseButton.tsx'), 'utf8');
    for (const name of ['sos-fab-static-ring', 'sos-fab-alerting']) {
      expect(source.match(new RegExp(`.?${name}.?`, 'g'))?.filter((hit) => !/^[\s'"].*[\s'"]$/.test(hit)), name).toEqual([]);
      expect(source).toContain(name);
    }

    const { rerender, unmount } = render(<SosRaiseButton crewId="c1" />);
    const control = () => screen.getByRole('button', { name: 'Send SOS' });
    expect(control()).not.toHaveClass('sos-fab-alerting');
    expect(control()).not.toHaveClass('sos-fab-static-ring');
    rerender(<SosRaiseButton crewId="c1" alerting />);
    expect(control()).toHaveClass('sos-fab-alerting', 'sos-fab-static-ring');
    unmount();

    window.matchMedia = ((q: string) => ({
      matches: q.includes('reduce'),
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    render(<SosRaiseButton crewId="c1" alerting />);
    expect(control()).toHaveClass('sos-fab-static-ring');
    expect(control()).not.toHaveClass('sos-fab-alerting');
  });

  it('runs the ring back when the press ends too soon', () => {
    render(<SosRaiseButton crewId="c1" />);
    const control = screen.getByRole('button', { name: 'Send SOS' });
    const ring = control.querySelector('circle')!;
    fireEvent.pointerDown(control, { button: 0, pointerType: 'touch' });
    expect(ring.style.transition).toContain(`${SOS_CONTROL.holdMs}ms linear`);
    fireEvent.pointerUp(control);
    expect(ring.style.transition).toContain('var(--duration-fast)');
    expect(ring.getAttribute('stroke-dashoffset')).toBe(ring.getAttribute('stroke-dasharray'));
  });

  it('opens the dialog on a short press by a non-mouse, non-touch pointer', () => {
    render(<SosRaiseButton crewId="c1" />);
    const control = screen.getByRole('button', { name: 'Send SOS' });
    fireEvent.pointerDown(control, { button: 0, pointerType: 'pen' });
    fireEvent.pointerUp(control);
    fireEvent.click(control, { detail: 1 });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('does not promise a compass: the web has none', async () => {
    const user = userEvent.setup();
    render(<SosRaiseButton crewId="c1" />);
    await openWithKeyboard(user);
    expect(screen.getByRole('dialog').textContent).not.toMatch(/compass/i);
  });

  it('confirms before sending, then raises with the message and toasts success', async () => {
    const user = userEvent.setup();
    raiseSosSpy.mockResolvedValueOnce({});
    render(<SosRaiseButton crewId="c1" />);

    await openWithKeyboard(user);
    expect(screen.getByText('Send an SOS to your crew?')).toBeInTheDocument();
    expect(raiseSosSpy).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/message \(optional\)/i), 'Lost near Main Stage');
    await user.click(screen.getByRole('button', { name: 'Send SOS' }));

    expect(raiseSosSpy).toHaveBeenCalledWith('c1', { message: 'Lost near Main Stage' });
    expect(toastSpy).toHaveBeenCalledWith('SOS sent. Adding your location…', 'success');
    await waitFor(() => expect(toastSpy).toHaveBeenCalledWith(expect.stringContaining('without your location'), 'warning'));
    expect(updateSosLocationSpy).not.toHaveBeenCalled();
  });

  it('counts the characters left in the message', async () => {
    const user = userEvent.setup();
    render(<SosRaiseButton crewId="c1" />);
    await openWithKeyboard(user);
    const box = screen.getByLabelText(/message \(optional\)/i);
    expect(box).toHaveAccessibleDescription('280 characters left');
    await user.type(box, 'Lost');
    expect(box).toHaveAccessibleDescription('276 characters left');
  });

  it('sends the SOS before the location resolves, then adds the location', async () => {
    let deliverFix!: PositionCallback;
    Object.defineProperty(global.navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition: vi.fn((ok: PositionCallback) => (deliverFix = ok)) },
    });
    raiseSosSpy.mockResolvedValueOnce({});
    updateSosLocationSpy.mockResolvedValueOnce({});
    const user = userEvent.setup();
    render(<SosRaiseButton crewId="c1" />);
    await openWithKeyboard(user);
    await user.click(screen.getByRole('button', { name: 'Send SOS' }));
    await waitFor(() => expect(raiseSosSpy).toHaveBeenCalledWith('c1', {}));
    expect(updateSosLocationSpy).not.toHaveBeenCalled();
    act(() => deliverFix({ coords: { latitude: 28.5, longitude: -81.4, accuracy: 10 }, timestamp: 0 } as GeolocationPosition));
    await waitFor(() =>
      expect(updateSosLocationSpy).toHaveBeenCalledWith('c1', expect.objectContaining({ lat: 28.5, lng: -81.4 })),
    );
    expect(raiseSosSpy.mock.invocationCallOrder[0]).toBeLessThan(updateSosLocationSpy.mock.invocationCallOrder[0]!);
  });

  it('warns that the SOS has no location when the late update fails', async () => {
    Object.defineProperty(global.navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn((ok: PositionCallback) =>
          ok({ coords: { latitude: 28.5, longitude: -81.4, accuracy: 10 }, timestamp: 0 } as GeolocationPosition),
        ),
      },
    });
    raiseSosSpy.mockResolvedValueOnce({});
    updateSosLocationSpy.mockRejectedValueOnce({ status: 0 });
    const user = userEvent.setup();
    render(<SosRaiseButton crewId="c1" />);
    await openWithKeyboard(user);
    await user.click(screen.getByRole('button', { name: 'Send SOS' }));
    await waitFor(() => expect(toastSpy).toHaveBeenCalledWith(expect.stringContaining('without your location'), 'warning'));
  });

  it('toasts plain success when a position was attached', async () => {
    Object.defineProperty(global.navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn((ok: PositionCallback) =>
          ok({ coords: { latitude: 28.5, longitude: -81.4, accuracy: 10 }, timestamp: 0 } as GeolocationPosition),
        ),
      },
    });
    raiseSosSpy.mockResolvedValueOnce({});
    const user = userEvent.setup();
    render(<SosRaiseButton crewId="c1" />);
    await openWithKeyboard(user);
    await user.click(screen.getByRole('button', { name: 'Send SOS' }));
    await waitFor(() => expect(toastSpy).toHaveBeenCalledWith('Location added to your SOS', 'success'));
  });

  it('sends at once when the permission prompt is never answered', async () => {
    Object.defineProperty(global.navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition: vi.fn() },
    });
    raiseSosSpy.mockResolvedValueOnce({});
    const user = userEvent.setup();
    render(<SosRaiseButton crewId="c1" />);
    await openWithKeyboard(user);
    await user.click(screen.getByRole('button', { name: 'Send SOS' }));
    await waitFor(() => expect(raiseSosSpy).toHaveBeenCalledWith('c1', {}));
  });

  it('on 429 without an active SOS says it was not sent and keeps the dialog and the text', async () => {
    const user = userEvent.setup();
    raiseSosSpy.mockRejectedValueOnce({ status: 429 });
    render(<SosRaiseButton crewId="c1" />);

    await openWithKeyboard(user);
    await user.type(screen.getByLabelText(/message \(optional\)/i), 'I fell');
    await user.click(screen.getByRole('button', { name: 'Send SOS' }));

    expect(toastSpy).toHaveBeenCalledWith('This SOS was NOT sent. Wait 10 seconds, then send it again.', 'error');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText(/message \(optional\)/i)).toHaveValue('I fell');
  });

  it('takes the notice of a failed try away when the user sends again', async () => {
    const user = userEvent.setup();
    raiseSosSpy.mockRejectedValueOnce({ status: 0 }).mockResolvedValueOnce('sent');
    toastSpy.mockReturnValueOnce('failed-try');
    render(<SosRaiseButton crewId="c1" />);

    await openWithKeyboard(user);
    await user.click(screen.getByRole('button', { name: 'Send SOS' }));
    expect(removeToastSpy).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Send SOS' }));

    expect(removeToastSpy).toHaveBeenCalledWith('failed-try');
    expect(toastSpy).toHaveBeenCalledWith('SOS sent. Adding your location…', 'success');
  });

  it('with an SOS already active shows the already-active line, closes the dialog and still adds the location', async () => {
    const user = userEvent.setup();
    raiseSosSpy.mockResolvedValueOnce('active');
    render(<SosRaiseButton crewId="c1" />);

    await openWithKeyboard(user);
    await user.click(screen.getByRole('button', { name: 'Send SOS' }));

    expect(toastSpy).toHaveBeenCalledWith('You just sent an SOS. Wait a moment before sending another.', 'warning');
    expect(toastSpy).not.toHaveBeenCalledWith(expect.stringMatching(/^SOS sent\. /), 'success');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(navigator.geolocation.getCurrentPosition).toHaveBeenCalled();
  });

  it('on a network error shows the no-signal line and keeps the dialog open', async () => {
    const user = userEvent.setup();
    raiseSosSpy.mockRejectedValueOnce({ status: 0 });
    render(<SosRaiseButton crewId="c1" />);

    await openWithKeyboard(user);
    await user.click(screen.getByRole('button', { name: 'Send SOS' }));

    expect(toastSpy).toHaveBeenCalledWith(expect.stringMatching(/^No signal/), 'error');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  describe('names who gets the alert', () => {
    const openFor = async (festivals: { id: string; name: string }[]) => {
      useCrewStore.setState({ activeCrew: { id: 'c1', name: 'Old gang', festivalId: 'f-old' } } as never);
      useFestivalStore.setState({ currentFestival: { id: 'f-live', name: 'Live fest' }, festivals } as never);
      onTestFinished(() => {
        useCrewStore.setState({ activeCrew: null });
        useFestivalStore.setState({ currentFestival: null, festivals: [] });
      });
      const user = userEvent.setup();
      render(<SosRaiseButton crewId="c1" />);
      await openWithKeyboard(user);
    };

    it('the question and the button name the crew, and the question its festival when another one is selected', async () => {
      await openFor([{ id: 'f-old', name: 'Old fest' }, { id: 'f-live', name: 'Live fest' }]);
      const dialog = screen.getByRole('dialog', { name: 'Send an SOS to Old gang (Old fest)?' });
      expect(within(dialog).getByRole('button', { name: 'Send SOS to Old gang' })).toBeInTheDocument();
    });

    it('still says it is another festival when that festival is no longer listed', async () => {
      await openFor([{ id: 'f-live', name: 'Live fest' }]);
      expect(screen.getByRole('dialog', { name: 'Send an SOS to Old gang (another festival)?' })).toBeInTheDocument();
    });

    it('leaves the festival out when the crew belongs to the selected one', async () => {
      await openFor([]);
      act(() => useFestivalStore.setState({ currentFestival: { id: 'f-old', name: 'Old fest' } } as never));
      expect(screen.getByRole('dialog', { name: 'Send an SOS to Old gang?' })).toBeInTheDocument();
    });
  });

  it('returns focus to the opener on Escape', async () => {
    const user = userEvent.setup();
    render(<SosRaiseButton crewId="c1" />);
    const opener = screen.getByRole('button', { name: 'Send SOS' });
    opener.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(opener).toHaveFocus());
  });
});
