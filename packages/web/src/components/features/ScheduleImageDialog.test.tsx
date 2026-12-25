import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const festivalState: Record<string, unknown> = {};
const authState: { user: { username: string; name: string | null } | null } = { user: null };
vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(festivalState)),
  selectMyPicks: (s: { currentProfile?: { picks?: unknown }; guestPicks?: Record<string, unknown> }) =>
    s.currentProfile?.picks ?? s.guestPicks?.f1 ?? null,
  useCrewStore: (sel: (s: Record<string, unknown>) => unknown) => sel({ activeCrew: null, crewOverlap: {} }),
  useAuthStore: (sel: (s: Record<string, unknown>) => unknown) => sel(authState),
}));

const mockFetchPrintable = vi.fn();
vi.mock('@festie/shared/services', () => ({
  fetchPrintableSchedule: (...a: unknown[]) => mockFetchPrintable(...a),
}));

const mockCapture = vi.fn();
vi.mock('../../lib/shareImage', () => ({
  captureAndShareImage: (...a: unknown[]) => mockCapture(...a),
  captureAndShareImages: vi.fn(),
}));

const mockToast = vi.fn();
const mockToastError = vi.fn();
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast: mockToast, toastError: mockToastError }),
}));

const onDraw = vi.fn();
vi.mock('@festie/shared/utils/dayPoster', async (orig) => {
  const real = await orig<typeof import('@festie/shared/utils/dayPoster')>();
  return {
    ...real,
    onePoster: (input: Parameters<typeof real.onePoster>[0]) => {
      onDraw(input);
      return real.onePoster(input);
    },
  };
});

import ScheduleImageDialog from './ScheduleImageDialog';

const set = (id: string, dayIndex: number, startTime: string) => ({
  id,
  artist: `Artist ${id}`,
  stageId: 'st1',
  dayIndex,
  startTime,
  endTime: '23:00',
});

function setup(sets: unknown[], picks: Record<string, string>, story = true) {
  Object.keys(festivalState).forEach((k) => delete festivalState[k]);
  Object.assign(festivalState, {
    currentFestival: { id: 'f1', name: 'Bonnaroo' },
    currentProfile: { id: 'p1', picks },
    sets,
    stages: [{ id: 'st1', name: 'Main', color: '#00e8d0' }],
    days: [
      { id: 'd0', label: 'Day 1', date: '2026-06-10' },
      { id: 'd1', label: 'Day 2', date: '2026-06-11' },
    ],
    selectedDay: 0,
  });
  render(<ScheduleImageDialog />);
  fireEvent.click(screen.getByRole('button', { name: 'Save image' }));
  // The dialog opens on Lock screen; most cases here exercise the Story shape.
  if (story) fireEvent.click(screen.getByRole('button', { name: 'Story' }));
}

describe('ScheduleImageDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.user = null;
  });

  it('names the owner on Story and Print by display name, and never on the lock screen', () => {
    authState.user = { username: 'maya_login', name: 'Maya' };
    setup([set('s1', 0, '20:00')], { s1: 'must' });
    expect(screen.getByText('Maya’s picks')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    // The preview and the copy that goes to the printer.
    expect(screen.getAllByText('Maya’s picks')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Lock screen' }));
    expect(screen.getAllByText(/^Saved /).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/maya/i);
  });

  it('says My picks when there is no display name, and does not fall back to the login name', () => {
    authState.user = { username: 'maya_login', name: null };
    setup([set('s1', 0, '20:00')], { s1: 'must' });
    expect(screen.getByText('My picks')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/maya/i);
  });

  it('renders the spec copy and the shape and day controls', () => {
    setup([set('s1', 0, '20:00')], { s1: 'must' }, false);
    expect(screen.getByRole('button', { name: 'Lock screen' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Pick a shape and a day.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Story' }));
    expect(screen.getByText('Save your picks as an image')).toBeInTheDocument();
    expect(screen.getByText("One day per image. If your picks don't all fit, Must See picks come first.")).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Shape' })).toBeInTheDocument();
    expect(screen.getByText("A web page with your picks and your crew's schedules, ready to print.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Story' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Lock screen' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByLabelText('Day')).toBeInTheDocument();
  });

  it('lets a guest save an image from the picks on this device, without the printable page', () => {
    Object.keys(festivalState).forEach((k) => delete festivalState[k]);
    Object.assign(festivalState, {
      currentFestival: { id: 'f1', name: 'Bonnaroo' },
      currentProfile: null,
      guestPicks: { f1: { s1: 'must' } },
      sets: [set('s1', 0, '20:00')],
      stages: [{ id: 'st1', name: 'Main', color: '#00e8d0' }],
      days: [{ id: 'd0', label: 'Day 1', date: '2026-06-10' }],
      selectedDay: 0,
    });
    render(<ScheduleImageDialog />);
    fireEvent.click(screen.getByRole('button', { name: 'Save image' }));
    fireEvent.click(screen.getByRole('button', { name: 'Story' }));
    expect(screen.getByRole('button', { name: 'Save image' })).toBeInTheDocument();
    expect(screen.queryByText("A web page with your picks and your crew's schedules, ready to print.")).toBeNull();
  });

  it('shows a choice before it lays out the picture, and keeps Save and Print off until then', () => {
    setup([set('s1', 0, '20:00'), set('s2', 1, '21:00')], { s1: 'must', s2: 'must' });
    const seen: unknown[][] = [];
    onDraw.mockImplementation((input: { day: string; format: string }) => {
      const action = screen.getAllByRole('button', { name: input.format === 'print' ? 'Print' : 'Save image' }).at(-1) as HTMLButtonElement;
      seen.push([input.format, input.day, (screen.getByLabelText('Day') as HTMLSelectElement).value, action.disabled]);
    });
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    expect(seen).toEqual([['story', 'Day 2', '1', true], ['print', 'Day 2', '1', true]]);
    for (const button of screen.getAllByRole('button', { name: 'Print' })) expect(button).toBeEnabled();
    onDraw.mockReset();
  });

  describe('one day for every shape', () => {
    const TWO_DAYS = [set('s1', 0, '20:00'), set('s2', 1, '21:00')];
    const BOTH = { s1: 'must', s2: 'must' };
    const shape = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    const day = () => (screen.getByLabelText('Day') as HTMLSelectElement).value;

    it('keeps the day chosen on the lock screen for Story and Print and on the way back, and saves that day', async () => {
      mockCapture.mockResolvedValue('downloaded');
      setup(TWO_DAYS, BOTH, false);
      expect(day()).toBe('0');
      fireEvent.change(screen.getByLabelText('Day'), { target: { value: '1' } });
      for (const name of ['Story', 'Print', 'Lock screen', 'Story']) {
        shape(name);
        expect(day(), name).toBe('1');
      }
      fireEvent.click(screen.getByRole('button', { name: 'Save image' }));
      await waitFor(() => expect(mockCapture).toHaveBeenCalledOnce());
      expect((mockCapture.mock.calls[0]![1] as { filename: string }).filename).toBe('festie-bonnaroo-day-2-jun-11-story.png');
    });

    it('gives the lock screen the day chosen for a Story', () => {
      setup(TWO_DAYS, BOTH);
      fireEvent.change(screen.getByLabelText('Day'), { target: { value: '1' } });
      shape('Lock screen');
      expect(day()).toBe('1');
    });

    it('opens every shape on the next day once the picks of the selected day have ended', () => {
      // The page was opened on day 1, and the dialog on day 2.
      const now = vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 5, 10, 12, 40).getTime());
      setup(TWO_DAYS, BOTH, false);
      expect(day()).toBe('0');
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      now.mockReturnValue(new Date(2026, 5, 11, 12, 40).getTime());
      fireEvent.click(screen.getByRole('button', { name: 'Save image' }));
      for (const name of ['Lock screen', 'Story', 'Print']) {
        shape(name);
        expect(day(), name).toBe('1');
      }
      now.mockRestore();
    });

    it('shows one day of "All days" on a Story, and all of them again on the lock screen', async () => {
      mockCapture.mockResolvedValue('downloaded');
      setup(TWO_DAYS, BOTH, false);
      fireEvent.change(screen.getByLabelText('Day'), { target: { value: 'all' } });
      shape('Story');
      expect(day()).toBe('0');
      // The picture and its file name have that day too, not only the field.
      expect(screen.getByText('Day 1')).toBeInTheDocument();
      expect(screen.getByText('Artist s1')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Save image' }));
      await waitFor(() => expect(mockCapture).toHaveBeenCalledOnce());
      expect((mockCapture.mock.calls[0]![1] as { filename: string }).filename).toBe('festie-bonnaroo-day-1-jun-10-story.png');
      shape('Lock screen');
      expect(day()).toBe('all');
    });

    it('names the shape and the day directly above Save, also after "All days" becomes one day', () => {
      setup(TWO_DAYS, BOTH, false);
      /** The line right before the button that saves or prints. */
      const line = () => screen.getAllByRole('button', { name: /^(Save( \d+)? images?|Print)$/ }).at(-1)!.previousElementSibling!.textContent;
      const choose = (value: string) => fireEvent.change(screen.getByLabelText('Day'), { target: { value } });
      expect(line()).toBe('Lock screen, Day 1');
      choose('all');
      expect(line()).toBe('Lock screen, all days');
      shape('Story');
      expect(line()).toBe('Story, Day 1');
      choose('1');
      expect(line()).toBe('Story, Day 2');
      shape('Print');
      expect(line()).toBe('Print, Day 2');
      shape('Lock screen');
      expect(line()).toBe('Lock screen, Day 2');
    });
  });

  it('puts the day in the same pane as the preview and Save, which a phone shows first', () => {
    setup([set('s1', 0, '20:00')], { s1: 'must' });
    for (const name of ['Story', 'Lock screen']) {
      fireEvent.click(screen.getByRole('button', { name }));
      const pane = screen.getByLabelText('Day').closest('div.order-1')!;
      expect(pane, name).toContainElement(screen.getByRole('button', { name: 'Save image' }));
    }
  });

  it('says "no picks yet" without picks, and does not blame the set times', () => {
    setup([set('s1', 0, '20:00')], {});
    expect(screen.getByText('You have no picks yet.')).toBeInTheDocument();
    expect(screen.queryByText(/None of your picks/)).toBeNull();
  });

  it('swaps in the lock-screen options when Lock screen is selected', () => {
    setup([set('s1', 0, '20:00')], { s1: 'must' });
    expect(screen.queryByRole('group', { name: 'Show' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lock screen' }));
    expect(screen.getByRole('group', { name: 'Show' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'My picks' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('disables a day with only TBA picks', () => {
    setup([set('s1', 0, '20:00'), set('s2', 1, '')], { s1: 'must', s2: 'must' });
    const options = screen.getAllByRole('option') as HTMLOptionElement[];
    expect(options[0]!.disabled).toBe(false);
    expect(options[1]!.disabled).toBe(true);
    expect(options[1]!.textContent).toContain('no timed picks');
  });

  it('shows the failure toast when capture rejects', async () => {
    mockCapture.mockRejectedValue(new Error('Capture failed'));
    setup([set('s1', 0, '20:00')], { s1: 'must' });
    fireEvent.click(screen.getByRole('button', { name: 'Save image' }));
    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(expect.any(Error), "Couldn't make the image. Try again."),
    );
  });

  it('shows the download toast when the image downloads', async () => {
    mockCapture.mockResolvedValue('downloaded');
    setup([set('s1', 0, '20:00')], { s1: 'must' });
    fireEvent.click(screen.getByRole('button', { name: 'Save image' }));
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Image saved to your downloads.', 'success'));
  });

  it('shows the printable success toast', async () => {
    mockFetchPrintable.mockResolvedValue('<html></html>');
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    setup([set('s1', 0, '20:00')], { s1: 'must' });
    fireEvent.click(screen.getByRole('button', { name: 'Download printable page' }));
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith('Printable page saved to your downloads.', 'success'),
    );
  });

  it('Print shape swaps the primary button for Print and calls window.print', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    setup([set('s1', 0, '20:00')], { s1: 'must' });
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    expect(screen.queryByRole('button', { name: 'Save image' })).toBeNull();
    const poster = document.querySelector('.festie-print-poster > div');
    expect(poster).toHaveStyle({ backgroundColor: '#ffffff' });
    expect(poster).toHaveTextContent('Artist s1');
    const buttons = screen.getAllByRole('button', { name: 'Print' });
    fireEvent.click(buttons[buttons.length - 1]!);
    expect(print).toHaveBeenCalledOnce();
    print.mockRestore();
  });

  it('shows the nothing-to-draw text and keeps the printable button when no day has timed picks', () => {
    setup([set('s1', 0, '')], { s1: 'must' });
    expect(
      screen.getByText('None of your picks have a set time yet, so there is nothing to draw.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save image' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Shape' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download printable page' })).toBeInTheDocument();
  });

  it('keeps the shape choice on screen in the nothing-to-draw state, so the user can go back', () => {
    setup([set('s1', 0, '')], { s1: 'must' });
    fireEvent.click(screen.getByRole('button', { name: 'Lock screen' }));
    expect(screen.getByRole('group', { name: 'Show' })).toBeInTheDocument();
  });

  it('says how many picks of the chosen day have no set time and are not drawn', () => {
    const sets = [set('s1', 0, '20:00'), set('s2', 0, ''), set('s3', 1, '21:00'), set('s4', 1, ''), set('s5', 1, '')];
    setup(sets, Object.fromEntries(sets.map((s) => [s.id, 'must'])));
    expect(screen.getByText('1 pick has no set time yet and is not drawn.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '1' } });
    expect(screen.getByText('2 picks have no set time yet and are not drawn.')).toBeInTheDocument();
  });

  it('says nothing about picks without a time on another day', () => {
    setup([set('s1', 0, '20:00'), set('s2', 1, '')], { s1: 'must', s2: 'must' });
    expect(screen.queryByText(/no set time yet/)).toBeNull();
  });
});
