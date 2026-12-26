import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FestivalSet, Priority } from '@festie/shared/types';

// Radix defers onCloseAutoFocus with setTimeout(0), so on a set switch it runs after the next panel has opened.
const radixClose = vi.hoisted(() => ({ deferred: false }));
// Mock the Radix dialog; the sheet drag itself is real.
vi.mock('@radix-ui/react-dialog', () => ({
  Root: ({ children, open }: { children: React.ReactNode; open: boolean }) =>
    open ? <div data-testid="drawer-root">{children}</div> : null,
  Portal: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Overlay: ({ className }: { className?: string }) => <div data-testid="drawer-overlay" className={className} />,
  // Radix runs onOpenAutoFocus on mount and onCloseAutoFocus on unmount; mirror that.
  Content: ({
    children,
    ref,
    onOpenAutoFocus,
    onCloseAutoFocus,
    ...props
  }: {
    children: React.ReactNode;
    ref?: React.Ref<HTMLDivElement>;
    'aria-label'?: string;
    'data-focus-sink'?: boolean;
    onOpenAutoFocus?: (e: Event) => void;
    onCloseAutoFocus?: (e: Event) => void;
  }) => {
    const open = React.useRef(onOpenAutoFocus);
    const close = React.useRef(onCloseAutoFocus);
    open.current = onOpenAutoFocus;
    close.current = onCloseAutoFocus;
    React.useLayoutEffect(() => {
      open.current?.(new Event('focusScope.autoFocusOnMount', { cancelable: true }));
      return () => {
        const runClose = () => close.current?.(new Event('focusScope.autoFocusOnUnmount', { cancelable: true }));
        if (radixClose.deferred) setTimeout(runClose);
        else runClose();
      };
    }, []);
    return (
      <div ref={ref} role="dialog" data-testid="drawer-content" aria-label={props['aria-label']} tabIndex={-1} data-focus-sink={props['data-focus-sink']}>
        {children}
      </div>
    );
  },
  Title: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <h2 className={className}>{children}</h2>
  ),
  Description: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <p className={className}>{children}</p>
  ),
}));

// Mock useToast
const mockToast = vi.fn();
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast: mockToast, toastError: vi.fn() }),
}));

// Mock useDetailPanelData
const mockSavePick = vi.fn(async () => {});
const mockSaveNote = vi.fn(async () => {});
const mockSaveReminder = vi.fn(async () => {});
vi.mock('./useDetailPanelData', () => ({
  useDetailPanelData: vi.fn(() => ({
    currentFestival: { id: 'fest-1', name: 'Test Fest' },
    festivalDays: [],
    currentProfile: { id: 'prof-1', picks: {}, notes: {} },
    b2bSeparator: 'b2b',
    stageColor: '#ff3366',
    stageName: 'Main Stage',
    myPick: null as Priority | null,
    myReminder: undefined as number | undefined,
    artistName: 'Daft Punk',
    sub: '',
    artistLinks: [],
    isB2B: false,
    primaryArtist: null,
    allGenres: [],
    conflicts: [],
    others: [],
    whoTitle: "Who's going",
    whoTotal: 0,
    savePick: mockSavePick,
    saveReminder: mockSaveReminder,
  })),
}));

vi.mock('@festie/shared/services/api', () => ({
  api: { get: vi.fn(async () => null), post: vi.fn(async () => {}) },
  mapErrorToUserMessage: (_err: unknown, fallback: string) => fallback,
}));

const storeStages = vi.hoisted(() => ({ value: [] as Array<{ id: string; latitude: number | null; longitude: number | null }> }));
vi.mock('@festie/shared/stores/festivalStore', () => ({
  useFestivalStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) => selector({ loadProfiles: vi.fn(), stages: storeStages.value }),
    { getState: vi.fn(() => ({ loadProfiles: vi.fn() })) },
  ),
}));

const mockSelect = vi.hoisted(() => vi.fn());
vi.mock('../../hooks/useHaptics', () => ({
  useHaptics: vi.fn(() => ({
    select: mockSelect,
    success: vi.fn(),
    warning: vi.fn(),
  })),
}));

vi.mock('@festie/shared/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@festie/shared/utils')>()),
  hasSetStarted: vi.fn(() => false),
}));

// Mock sub-components to isolate DetailPanel behavior
vi.mock('./RatingButtons', () => ({ default: () => <div data-testid="rating-buttons" /> }));
vi.mock('./DetailArtistHeader', () => ({
  default: ({ artistName }: { artistName: string }) => <div data-testid="artist-header">{artistName}</div>,
}));
vi.mock('./DetailSpotifySection', () => ({
  default: ({ status, logoHref }: { status: string; logoHref?: string }) => (
    <div data-testid="spotify-section" data-logo-href={logoHref}>{status}</div>
  ),
}));
const mockUseSpotifyPreview = vi.fn((): { status: string; preview: unknown } => ({ status: 'none', preview: null }));
vi.mock('../../hooks/useSetStatus', () => ({
  useNow: () => 0,
  useSetStatus: () => statusMock.value,
}));
vi.mock('./ClashPrompt', () => ({
  default: ({ onClear }: { onClear: (id: string, label: string) => void }) => (
    <button onClick={() => onClear('other-1', 'Other Act')}>Clash Clear</button>
  ),
}));
const mockClearPick = vi.fn();
const readOnlyMock = vi.hoisted(() => ({ value: false }));
const endedMock = vi.hoisted(() => ({ value: false }));
const statusMock = vi.hoisted(() => ({ value: null as null | { status: string; label: string } }));
const moveMock = vi.hoisted(() => ({ value: null as null | { chip: string; line: string; a11y: string } }));
vi.mock('@festie/shared/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@festie/shared/hooks')>()),
  useSpotifyPreview: () => mockUseSpotifyPreview(),
  usePickClear: () => mockClearPick,
  useCanPick: () => true,
  useFestivalReadOnly: () => readOnlyMock.value,
  useFestivalEnded: () => readOnlyMock.value || endedMock.value,
  useSetMove: () => moveMock.value,
  useViewAs: () => ({ target: null, clear: vi.fn(), ...mockViewAs }),
}));
vi.mock('../../hooks/useUndoNotifier', () => ({ useUndoNotifier: () => ({}) }));
vi.mock('./DetailPriorityPicker', () => ({
  default: ({ onPriorityClick }: { onPriorityClick: (p: Priority | null) => void }) => (
    <div data-testid="priority-picker">
      <button onClick={() => onPriorityClick('must')}>Pick Must</button>
      <button onClick={() => onPriorityClick(null)}>Clear Pick</button>
    </div>
  ),
}));
vi.mock('./DetailCrewSection', () => ({
  default: ({ title, onViewAs }: { title: string; onViewAs?: (id: string) => void }) => (
    <div data-testid="crew-section">
      {title}
      <button onClick={() => onViewAs?.('p2')}>View as Ana</button>
    </div>
  ),
}));
vi.mock('./DetailNotesSection', () => ({
  NoteStatusLine: () => null,
  READ_ONLY_FIELD: '',
}));
vi.mock('../../hooks/usePushNotifications', () => ({
  usePushNotifications: () => ({
    permissionState: 'granted',
    unsupportedReason: null,
    requestPermission: vi.fn(),
    registerToken: vi.fn(),
  }),
}));
const mockNavigate = vi.hoisted(() => vi.fn());
const mockPathname = vi.hoisted(() => ({ value: '/cards' }));
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ pathname: mockPathname.value }),
}));
const mockViewAs = vi.hoisted(() => ({ start: vi.fn(), canView: vi.fn(() => true) }));
const reportForm = vi.hoisted(() => ({ fail: false }));
vi.mock('./ReportDialog', () => {
  if (reportForm.fail) throw new Error('chunk failed');
  return { default: () => null };
});
vi.mock('./ReportSetDialog', () => ({
  default: ({ open, festivalId, setId }: { open: boolean; festivalId: string; setId: string }) =>
    open ? <div data-testid="report-set-dialog">{festivalId}:{setId}</div> : null,
}));
vi.mock('./AlsoPlaysSection', () => ({ default: () => <div data-testid="also-plays" /> }));
vi.mock('./SetContextSection', () => ({ default: () => <div data-testid="set-context" /> }));

import DetailPanel from './DetailPanel';
import { onLazyLoadFailed } from '../../lib/lazyMount';
import { hasSetStarted, formatSetWhen } from '@festie/shared/utils';
import { useDetailPanelData } from './useDetailPanelData';
import { useFestivalDataStore } from '@festie/shared/stores/festivalDataStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { GUEST_PROMPT_COPY } from '@festie/shared/constants';
import { useNotificationPrefsStore, useAuthStore } from '@festie/shared/stores';

function makeSet(overrides: Partial<FestivalSet> = {}): FestivalSet {
  return makeFestivalSet({ artist: 'Daft Punk', ...overrides });
}

function defaultDetailData() {
  return {
    currentFestival: { id: 'fest-1', name: 'Test Fest' } as ReturnType<typeof useDetailPanelData>['currentFestival'],
    festivalDays: [],
    currentProfile: { id: 'prof-1', picks: {}, notes: {} } as ReturnType<typeof useDetailPanelData>['currentProfile'],
    b2bSeparator: 'b2b',
    stageColor: '#ff3366',
    stageName: 'Main Stage',
    myPick: null as Priority | null,
    myReminder: undefined as number | undefined,
    reminderIsDefault: false,
    getMyPick: vi.fn(() => null) as ReturnType<typeof useDetailPanelData>['getMyPick'],
    artistName: 'Daft Punk',
    sub: '',
    artistLinks: [] as ReturnType<typeof useDetailPanelData>['artistLinks'],
    isB2B: false,
    primaryArtist: undefined as ReturnType<typeof useDetailPanelData>['primaryArtist'],
    allGenres: [] as string[],
    conflicts: [] as ReturnType<typeof useDetailPanelData>['conflicts'],
    others: [] as ReturnType<typeof useDetailPanelData>['others'],
    whoTitle: "Who's going",
    whoTotal: 0,
    savePick: mockSavePick,
    saveReminder: mockSaveReminder,
  };
}

/** The sections below the peek fold mount after the first frame. */
async function renderFull(ui: React.ReactElement) {
  const view = render(ui);
  await screen.findByTestId('crew-section');
  return view;
}

describe('DetailPanel', () => {
  const defaultProps = {
    set: makeSet(),
    onClose: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    readOnlyMock.value = false;
    mockPathname.value = '/cards';
    vi.mocked(useDetailPanelData).mockReturnValue(defaultDetailData());
    vi.mocked(hasSetStarted).mockReturnValue(false);
    mockUseSpotifyPreview.mockReturnValue({ status: 'none', preview: null });
    useFestivalDataStore.setState({ saveNote: mockSaveNote } as never);
    useNotificationPrefsStore.setState({ loadPrefs: vi.fn(async () => {}) } as never);
    useAuthStore.setState({ user: { id: 'u1', username: 'asir' } } as never);
  });

  // Keep this first: the form stays loaded for the rest of the file.
  it('says so when the report form does not load, and opens it on the next tap', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const told = vi.fn();
    const stop = onLazyLoadFailed(told);
    reportForm.fail = true;
    const user = userEvent.setup();
    await renderFull(<DetailPanel {...defaultProps} />);
    const report = screen.getByRole('button', { name: 'Report a problem with this set' });
    await user.click(report);
    await waitFor(() => expect(told).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('report-set-dialog')).not.toBeInTheDocument();
    reportForm.fail = false;
    await user.click(report);
    expect(await screen.findByTestId('report-set-dialog')).toBeInTheDocument();
    expect(told).toHaveBeenCalledTimes(1);
    stop();
    logged.mockRestore();
  });

  it('offers Show stage on map for a mapped stage and navigates to it', async () => {
    storeStages.value = [{ id: 'stage-1', latitude: 28.5, longitude: -81.4 }];
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<DetailPanel {...defaultProps} onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Show stage on map' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/map', search: { focusStage: 'stage-1' } });
    storeStages.value = [];
  });

  it('shows no Show stage on map button for an unmapped stage', () => {
    storeStages.value = [{ id: 'stage-1', latitude: null, longitude: null }];
    render(<DetailPanel {...defaultProps} />);
    expect(screen.queryByRole('button', { name: 'Show stage on map' })).not.toBeInTheDocument();
    storeStages.value = [];
  });

  describe('focus return', () => {
    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('eases the press of the Share and Close buttons both ways', () => {
      render(<DetailPanel {...defaultProps} />);
      for (const name of ['Share this set', 'Close detail panel']) {
        expect(screen.getByRole('button', { name }).className).toMatch(/transition-\[[^\]]*scale[^\]]*\]/);
      }
    });

    it('focuses the close button on open and returns focus to the opener on close', () => {
      const opener = document.createElement('button');
      document.body.appendChild(opener);
      opener.focus();
      const { unmount } = render(<DetailPanel {...defaultProps} />);
      expect(screen.getByRole('button', { name: 'Close detail panel' })).toHaveFocus();
      unmount();
      expect(opener).toHaveFocus();
    });

    it('focuses the panel, not the close button, when opened from a deep link with no opener', () => {
      render(<DetailPanel {...defaultProps} />);
      const panel = screen.getByTestId('drawer-content');
      expect(panel).toHaveAttribute('data-focus-sink');
      expect(panel).toHaveFocus();
    });

    it('falls back to the grid cell open button when the opener is gone', () => {
      const cell = document.createElement('div');
      cell.setAttribute('data-set-id', 'set-1');
      const cellButton = document.createElement('button');
      cellButton.setAttribute('data-open', '');
      cell.appendChild(cellButton);
      document.body.appendChild(cell);
      const opener = document.createElement('button');
      document.body.appendChild(opener);
      opener.focus();
      const { unmount } = render(<DetailPanel {...defaultProps} />);
      opener.remove();
      unmount();
      expect(cellButton).toHaveFocus();
    });

    it('falls back to the main region when neither the opener nor a grid cell is on the page', () => {
      const main = document.createElement('main');
      main.id = 'main-content';
      document.body.appendChild(main);
      const { unmount } = render(<DetailPanel {...defaultProps} />);
      unmount();
      expect(main).toHaveFocus();
    });

    describe('after a switch to another set', () => {
      // AppShell keys the panel by set id, so a switch remounts it.
      function KeyedPanel() {
        const openerRef = React.useRef<HTMLElement | null>(null);
        const detailSet = useUIStore((s) => s.detailSet);
        return detailSet && <DetailPanel key={detailSet.id} set={detailSet} onClose={vi.fn()} openerRef={openerRef} />;
      }
      const show = async (set: FestivalSet | null) => {
        await act(async () => {
          useUIStore.setState({ detailSet: set });
          await new Promise((done) => setTimeout(done, 5));
        });
      };
      const addButton = () => document.body.appendChild(document.createElement('button'));

      beforeEach(() => {
        radixClose.deferred = true;
      });
      afterEach(() => {
        radixClose.deferred = false;
        useUIStore.setState({ detailSet: null });
      });

      it('keeps focus in the new panel, then returns it to the first opener on close', async () => {
        const opener = addButton();
        opener.focus();
        render(<KeyedPanel />);
        await show(makeSet({ id: 'set-1' }));
        await show(makeSet({ id: 'set-2' }));
        expect(screen.getByTestId('drawer-content')).toContainElement(document.activeElement as HTMLElement);
        await show(null);
        expect(opener).toHaveFocus();
      });

      it('forgets the opener on close, so the next open returns to its own', async () => {
        const first = addButton();
        const second = addButton();
        first.focus();
        render(<KeyedPanel />);
        await show(makeSet({ id: 'set-1' }));
        await show(null);
        second.focus();
        await show(makeSet({ id: 'set-2' }));
        await show(null);
        expect(second).toHaveFocus();
      });
    });
  });

  it('draws the overlay with the shared scrim token', () => {
    render(<DetailPanel {...defaultProps} />);
    const overlay = screen.getByTestId('drawer-overlay');
    expect(overlay.className).toContain('bg-[var(--color-scrim)]');
    expect(overlay.className).not.toContain('bg-black');
  });

  it('renders the drawer with set detail aria-label', () => {
    render(<DetailPanel {...defaultProps} />);
    expect(screen.getByLabelText('Set detail panel')).toBeInTheDocument();
  });

  it('opens at full height on a short landscape viewport so the pick buttons are reachable', () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      ...original(query),
      matches: query === '(max-height: 500px)',
    })) as typeof window.matchMedia;
    try {
      render(<DetailPanel {...defaultProps} />);
      expect(screen.getByTestId('drawer-content').querySelector('.overflow-y-auto')).not.toBeNull();
    } finally {
      window.matchMedia = original;
    }
  });

  describe('phone sheet at the peek position', () => {
    const body = () => screen.getByTestId('drawer-content').querySelector('.overflow-hidden, .overflow-y-auto') as HTMLElement;

    it('opens with a body that does not scroll, because the sheet peeks', () => {
      render(<DetailPanel {...defaultProps} />);
      expect(body().className).toContain('overflow-hidden');
    });

    it('expands when focus moves into the body, so a keyboard user can reach the controls below the fold', () => {
      render(<DetailPanel {...defaultProps} />);
      act(() => screen.getByText('Clash Clear').focus());
      expect(body().className).toContain('overflow-y-auto');
    });

    it('expands when focus reaches the toast buttons, which Toast.tsx puts below the fold', () => {
      render(<DetailPanel {...defaultProps} />);
      const keys = document.createElement('div');
      keys.dataset.toastKeys = '';
      const undo = keys.appendChild(document.createElement('button'));
      screen.getByRole('dialog').append(keys);
      act(() => undo.focus());
      expect(body().className).toContain('overflow-y-auto');
    });

    it('has a handle button that toggles between peek and full', async () => {
      render(<DetailPanel {...defaultProps} />);
      await userEvent.click(screen.getByRole('button', { name: 'Expand set details' }));
      expect(body().className).toContain('overflow-y-auto');
      await userEvent.click(screen.getByRole('button', { name: 'Collapse set details' }));
      expect(body().className).toContain('overflow-hidden');
    });
  });

  describe('sections below the peek fold', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('mounts them after the first commit, so the sheet can start to slide', async () => {
      render(<DetailPanel {...defaultProps} />);
      expect(screen.getByTestId('artist-header')).toBeInTheDocument();
      expect(screen.getByTestId('priority-picker')).toBeInTheDocument();
      expect(screen.queryByTestId('crew-section')).not.toBeInTheDocument();
      expect(await screen.findByTestId('crew-section')).toBeInTheDocument();
    });

    it.each([
      ['on the side panel', '(min-width: 1024px)', {}],
      ['in a full-height sheet', '(max-height: 500px)', {}],
      ['when the card asked for the player', '', { autoOpenSpotify: true }],
    ])('mounts everything at once %s', (_where, media, props) => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === media, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
      render(<DetailPanel {...defaultProps} {...props} />);
      expect(screen.getByTestId('crew-section')).toBeInTheDocument();
    });

    it('mounts everything at once when the sheet is expanded, and keeps it after a collapse', async () => {
      const user = userEvent.setup();
      render(<DetailPanel {...defaultProps} />);
      fireEvent.click(screen.getByRole('button', { name: 'Expand set details' }));
      expect(screen.getByTestId('crew-section')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Collapse set details' }));
      expect(screen.getByTestId('crew-section')).toBeInTheDocument();
    });
  });

  describe('leaving and switching sets', () => {
    const sheet = () => screen.getByTestId('drawer-content');

    it('switches sets inside the same sheet: height kept, body scrolled to the top, focus on Close', async () => {
      const { rerender } = render(<DetailPanel {...defaultProps} />);
      await userEvent.click(screen.getByRole('button', { name: 'Expand set details' }));
      const before = sheet();
      const body = before.querySelector('.overflow-y-auto')!;
      body.scrollTop = 200;
      act(() => screen.getByText('Clash Clear').focus());
      rerender(<DetailPanel {...defaultProps} set={makeSet({ id: 'set-2' })} />);
      expect(sheet()).toBe(before);
      expect(screen.getByRole('button', { name: 'Collapse set details' })).toBeInTheDocument();
      expect(before.querySelector('.overflow-y-auto')!.scrollTop).toBe(0);
      expect(screen.getByRole('button', { name: 'Close detail panel' })).toHaveFocus();
    });

    it.each([
      [0.7, 0, 0, 'Expand set details'],
      [0.8, 1, 0, 'Expand set details'],
      [0.1, 0, 1, 'Collapse set details'],
    ])('a slow drag let go with the top at %s of the window closes it %i times, from where it was let go, and buzzes %i times', async (share, times, buzzes, handle) => {
      const onClose = vi.fn();
      render(<DetailPanel {...defaultProps} onClose={onClose} />);
      HTMLElement.prototype.setPointerCapture = vi.fn();
      const finger = (clientY: number) => ({ pointerId: 1, button: 0, buttons: 1, clientX: 60, clientY });
      const top = window.innerHeight * share;
      // The first 8 px turn the press into a drag, and the sheet follows from there. It starts at half height.
      fireEvent.pointerDown(sheet(), finger(400));
      fireEvent.pointerMove(sheet(), finger(410));
      fireEvent.pointerMove(sheet(), finger(410 + top - window.innerHeight / 2));
      expect(parseFloat(sheet().style.translate.split(' ')[1]!)).toBeCloseTo(top);
      // A finger that rests before it lets go throws nothing.
      await new Promise((done) => setTimeout(done, 100));
      const glide = vi.spyOn(sheet(), 'animate');
      fireEvent.pointerUp(sheet(), { ...finger(410 + top - window.innerHeight / 2), buttons: 0 });
      expect(onClose).toHaveBeenCalledTimes(times);
      const first = (glide.mock.calls[0]![0] as { translate: string[] }).translate[0]!;
      expect(Math.abs(parseFloat(first.split(' ')[1]!) - top)).toBeLessThan(12);
      expect(mockSelect).toHaveBeenCalledTimes(buzzes);
      expect(screen.getByRole('button', { name: handle })).toBeInTheDocument();
    });
  });

  it('renders the stage name badge', () => {
    render(<DetailPanel {...defaultProps} />);
    expect(screen.getByText('Main Stage')).toBeInTheDocument();
  });

  it('renders the artist header with artist name', () => {
    render(<DetailPanel {...defaultProps} />);
    expect(screen.getByTestId('artist-header')).toHaveTextContent('Daft Punk');
  });

  it('renders formatted time range', () => {
    render(<DetailPanel {...defaultProps} />);
    expect(screen.getByTestId('set-when')).toHaveTextContent('2–3 PM');
  });

  it('renders the when line from formatSetWhen', () => {
    render(<DetailPanel {...defaultProps} />);
    expect(screen.getByTestId('set-when').textContent).toBe(formatSetWhen(defaultProps.set, [], null));
  });

  it('reads the when line to a screen reader with both times in full', () => {
    render(<DetailPanel {...defaultProps} />);
    expect(screen.getByTestId('set-when')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('2:00 PM to 3:00 PM')).toHaveClass('sr-only');
  });

  it('renders TBA when times are missing', () => {
    render(<DetailPanel {...defaultProps} set={makeSet({ startTime: '', endTime: '' })} />);
    expect(screen.getByTestId('set-when')).toHaveTextContent('Time TBA');
  });

  it('renders the close button', () => {
    render(<DetailPanel {...defaultProps} />);
    expect(screen.getByLabelText('Close detail panel')).toBeInTheDocument();
  });

  it('calls onClose when close button is clicked', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<DetailPanel {...defaultProps} onClose={onClose} />);
    await user.click(screen.getByLabelText('Close detail panel'));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('spaces the pick controls and clash cards by the section token and hides an empty action column', () => {
    render(<DetailPanel {...defaultProps} />);
    const actions = screen.getByTestId('set-actions');
    expect(actions.className).toContain('gap-[var(--space-4)]');
    expect(actions.className).toContain('mb-[var(--space-4)]');
    expect(actions.className).toContain('empty:hidden');
  });

  it('opens the report dialog for the set from Report a problem with this set', async () => {
    const user = userEvent.setup();
    await renderFull(<DetailPanel {...defaultProps} />);
    expect(screen.queryByTestId('report-set-dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Report a problem with this set' }));
    expect(await screen.findByTestId('report-set-dialog')).toHaveTextContent(`fest-1:${defaultProps.set.id}`);
  });

  it('hides Report a problem with this set from a guest', async () => {
    useAuthStore.setState({ user: null } as never);
    await renderFull(<DetailPanel {...defaultProps} />);
    expect(screen.queryByRole('button', { name: 'Report a problem with this set' })).not.toBeInTheDocument();
  });

  it('renders the priority picker when user has a profile', () => {
    render(<DetailPanel {...defaultProps} />);
    expect(screen.getByTestId('priority-picker')).toBeInTheDocument();
  });

  it('renders the priority picker and no Join Festival button when signed in with no profile', async () => {
    vi.mocked(useDetailPanelData).mockReturnValue({
      ...defaultDetailData(),
      currentProfile: null,
    });
    await renderFull(<DetailPanel {...defaultProps} />);
    expect(screen.getByTestId('priority-picker')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Join Festival/ })).not.toBeInTheDocument();
  });

  it('shows a join line instead of the note input when signed in with no profile', async () => {
    vi.mocked(useDetailPanelData).mockReturnValue({
      ...defaultDetailData(),
      currentProfile: null,
    });
    await renderFull(<DetailPanel {...defaultProps} />);
    expect(screen.getByText(GUEST_PROMPT_COPY.joinForNotes)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /note/i })).not.toBeInTheDocument();
  });

  describe('join this festival', () => {
    const noProfile = () =>
      vi.mocked(useDetailPanelData).mockReturnValue({ ...defaultDetailData(), currentProfile: null });

    it('calls joinFestival with the festival id on click', async () => {
      const joinFestival = vi.fn(async () => {});
      useFestivalDataStore.setState({ joinFestival } as never);
      noProfile();
      await renderFull(<DetailPanel {...defaultProps} />);
      await userEvent.click(screen.getByRole('button', { name: 'Join this festival' }));
      expect(joinFestival).toHaveBeenCalledWith('fest-1');
    });

    it('shows the busy label and blocks a second tap while joining', async () => {
      let finish: () => void = () => {};
      const joinFestival = vi.fn(() => new Promise<void>((res) => { finish = res; }));
      useFestivalDataStore.setState({ joinFestival } as never);
      noProfile();
      await renderFull(<DetailPanel {...defaultProps} />);
      await userEvent.click(screen.getByRole('button', { name: 'Join this festival' }));
      const busy = screen.getByRole('button', { name: 'Joining…' });
      expect(busy).toHaveAttribute('aria-busy', 'true');
      await userEvent.click(busy);
      expect(joinFestival).toHaveBeenCalledTimes(1);
      await act(async () => finish());
      expect(screen.getByRole('button', { name: 'Join this festival' })).toBeInTheDocument();
    });

    it('toasts the mapped error when the join fails', async () => {
      useFestivalDataStore.setState({ joinFestival: vi.fn(async () => { throw new Error('boom'); }) } as never);
      noProfile();
      await renderFull(<DetailPanel {...defaultProps} />);
      await userEvent.click(screen.getByRole('button', { name: 'Join this festival' }));
      expect(mockToast).toHaveBeenCalledWith("Couldn't join this festival. Try again.", 'error');
    });

    it('hides the button on an archived festival', async () => {
      readOnlyMock.value = true;
      noProfile();
      await renderFull(<DetailPanel {...defaultProps} />);
      expect(screen.queryByText(GUEST_PROMPT_COPY.joinForNotes)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Join this festival' })).not.toBeInTheDocument();
    });

    it('keeps the sign-up path and no join button when signed out', async () => {
      useAuthStore.setState({ user: null } as never);
      noProfile();
      await renderFull(<DetailPanel {...defaultProps} />);
      expect(screen.queryByRole('button', { name: 'Join this festival' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument();
    });
  });

  it('shows the sign-in prompt to a guest and returns to the set after sign-in', async () => {
    useAuthStore.setState({ user: null } as never);
    vi.mocked(useDetailPanelData).mockReturnValue({
      ...defaultDetailData(),
      currentProfile: null,
    });
    await renderFull(<DetailPanel {...defaultProps} />);
    expect(screen.getByText(GUEST_PROMPT_COPY.setSheet)).toBeInTheDocument();
    expect(screen.getByTestId('priority-picker')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(defaultProps.onClose).toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/login', search: { next: '/set/set-1' } });
  });

  it.each([
    ['a guest', null, 'Create a free account to keep private notes and compare crew overlap.'],
    ['a member with no profile', { id: 'u1', username: 'a' }, 'Join this festival to unlock notes.'],
  ])('offers %s no reminders once the festival is over', async (_, user, line) => {
    endedMock.value = true;
    try {
      useAuthStore.setState({ user } as never);
      vi.mocked(useDetailPanelData).mockReturnValue({ ...defaultDetailData(), currentProfile: null });
      await renderFull(<DetailPanel {...defaultProps} />);
      expect(screen.getByText(line)).toBeInTheDocument();
    } finally {
      endedMock.value = false;
    }
  });

  it('shows a guest no sign-in prompt on an archived festival', async () => {
    readOnlyMock.value = true;
    useAuthStore.setState({ user: null } as never);
    vi.mocked(useDetailPanelData).mockReturnValue({ ...defaultDetailData(), currentProfile: null });
    await renderFull(<DetailPanel {...defaultProps} />);
    expect(screen.queryByText(GUEST_PROMPT_COPY.setSheet)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create account' })).not.toBeInTheDocument();
  });

  it('routes a ClashPrompt clear through usePickClear with the set id and label', async () => {
    const user = userEvent.setup();
    render(<DetailPanel {...defaultProps} />);
    await user.click(screen.getByText('Clash Clear'));
    expect(mockClearPick).toHaveBeenCalledWith('other-1', 'Other Act');
  });

  it('clears a pick through usePickClear when the priority is cleared', async () => {
    const user = userEvent.setup();
    render(<DetailPanel {...defaultProps} />);
    await user.click(screen.getByText('Clear Pick'));
    expect(mockClearPick).toHaveBeenCalledWith('set-1', 'Daft Punk');
    expect(mockSavePick).not.toHaveBeenCalled();
  });

  it('renders the crew section', async () => {
    await renderFull(<DetailPanel {...defaultProps} />);
    expect(screen.getByTestId('crew-section')).toBeInTheDocument();
  });

  it('calls savePick when a priority is selected', async () => {
    const user = userEvent.setup();
    render(<DetailPanel {...defaultProps} />);
    await user.click(screen.getByText('Pick Must'));
    expect(mockSavePick).toHaveBeenCalledWith('fest-1', 'set-1', 'must');
  });

  it('shows an error toast when savePick rejects', async () => {
    const user = userEvent.setup();
    mockSavePick.mockRejectedValueOnce(new Error('network'));
    render(<DetailPanel {...defaultProps} />);
    await user.click(screen.getByText('Pick Must'));
    expect(mockSavePick).toHaveBeenCalledWith('fest-1', 'set-1', 'must');
    expect(mockToast).toHaveBeenCalledWith("Couldn't save your pick. Try again.", 'error');
  });

  it('renders accessible title and description for screen readers', () => {
    render(<DetailPanel {...defaultProps} />);
    // Dialog.Title with sr-only renders the artist name
    expect(screen.getByText('Daft Punk', { selector: 'h2' })).toBeInTheDocument();
  });

  it('keeps the reminder picker behind the Reminder & note button', async () => {
    await renderFull(<DetailPanel {...defaultProps} />);
    expect(screen.queryByText('Remind me before it starts')).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: /Remind me/ }));
    expect(screen.getByText('Remind me before it starts')).toBeInTheDocument();
  });

  it('always renders Share and copies the set link without navigator.share', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<DetailPanel {...defaultProps} />);
    fireEvent.click(screen.getByLabelText('Share this set'));
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/\/set\/set-1$/)));
    expect(mockToast).toHaveBeenCalledWith('Link copied', 'success');
  });

  it.each(['loading', 'ready', 'offline', 'none'])('renders the Listen section for %s', async (status) => {
    mockUseSpotifyPreview.mockReturnValue({ status, preview: null });
    await renderFull(
      <DetailPanel
        {...defaultProps}
        set={makeSet({
          artist: 'Daft Punk',
          artists: [{ name: 'Daft Punk', links: { spotify: 'https://open.spotify.com/artist/abc123' } }],
        } as Partial<FestivalSet>)}
      />,
    );
    expect(screen.getByTestId('spotify-section')).toHaveTextContent(status);
  });

  it('attributes Spotify photos and genres with the Spotify logo and a link back to the artist page', async () => {
    const page = 'https://open.spotify.com/artist/abc123';
    await renderFull(
      <DetailPanel
        {...defaultProps}
        set={makeSet({
          artist: 'Daft Punk',
          artists: [{ name: 'Daft Punk', photo: 'https://i.scdn.co/image/abc', genres: ['house'], links: { spotify: page } }],
        } as Partial<FestivalSet>)}
      />,
    );
    const link = screen.getByTestId('spotify-attribution');
    expect(link).toHaveAttribute('href', page);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAccessibleName('Listen on Spotify');
    const logos = Array.from(link.querySelectorAll('img'));
    expect(logos.map((img) => img.getAttribute('src'))).toEqual(['/spotify/Full_Logo_White_RGB.svg', '/spotify/Full_Logo_Black_RGB.svg']);
    for (const img of logos) expect(Number(img.getAttribute('width'))).toBeGreaterThanOrEqual(70);
    // No player and the logo already links there, so the section would only repeat the link.
    expect(screen.queryByTestId('spotify-section')).not.toBeInTheDocument();
  });

  it('tells the Listen section which page the Spotify logo already links to', async () => {
    const page = 'https://open.spotify.com/artist/abc123';
    mockUseSpotifyPreview.mockReturnValue({ status: 'ready', preview: null });
    await renderFull(
      <DetailPanel
        {...defaultProps}
        set={makeSet({
          artist: 'Daft Punk',
          artists: [{ name: 'Daft Punk', genres: ['house'], links: { spotify: page } }],
        } as Partial<FestivalSet>)}
      />,
    );
    expect(screen.getByTestId('spotify-section')).toHaveAttribute('data-logo-href', page);
  });

  it('shows no Spotify attribution when no photo or genre came from Spotify', () => {
    render(
      <DetailPanel
        {...defaultProps}
        set={makeSet({ artist: 'Local Act', artists: [{ name: 'Local Act', photo: 'https://art.festie.us/a.jpg' }] } as Partial<FestivalSet>)}
      />,
    );
    expect(screen.queryByTestId('spotify-attribution')).not.toBeInTheDocument();
  });

  it('hides the Listen section without a Spotify artist link', async () => {
    await renderFull(<DetailPanel {...defaultProps} />);
    expect(screen.queryByTestId('spotify-section')).not.toBeInTheDocument();
  });

  it('hides the reminder picker when the set has no start time', async () => {
    await renderFull(<DetailPanel {...defaultProps} set={makeSet({ startTime: '', endTime: '' })} />);
    await userEvent.setup().click(screen.getByRole('button', { name: /note/i }));
    expect(screen.queryByText('Remind me before it starts')).not.toBeInTheDocument();
  });

  it('hides the reminder picker once the set has started', async () => {
    vi.mocked(hasSetStarted).mockReturnValue(true);
    await renderFull(<DetailPanel {...defaultProps} />);
    await userEvent.setup().click(screen.getByRole('button', { name: /note/i }));
    expect(screen.queryByText('Remind me before it starts')).not.toBeInTheDocument();
  });

  it('flushes a pending note save when the sheet unmounts within 500 ms', async () => {
    const { unmount } = await renderFull(<DetailPanel {...defaultProps} />);
    fireEvent.click(screen.getByRole('button', { name: /Remind me/ }));
    fireEvent.change(screen.getByLabelText('Your note'), { target: { value: 'meet at the rail' } });
    expect(mockSaveNote).not.toHaveBeenCalled();
    unmount();
    expect(mockSaveNote).toHaveBeenCalledTimes(1);
    expect(mockSaveNote).toHaveBeenCalledWith({ festivalId: 'fest-1', setId: 'set-1', note: 'meet at the rail' });
  });

  it('redraws nothing outside the note while it is typed in, and keeps the draft while closed', async () => {
    await renderFull(<DetailPanel {...defaultProps} />);
    const expander = screen.getByRole('button', { name: /Remind me/ });
    fireEvent.click(expander);
    const note = screen.getByLabelText('Your note');
    fireEvent.focus(note); // grows the sheet, which redraws the panel once
    // The panel body reads this hook once per render.
    vi.mocked(useDetailPanelData).mockClear();
    fireEvent.change(note, { target: { value: 'meet' } });
    fireEvent.change(note, { target: { value: 'meet at the rail' } });
    expect(useDetailPanelData).not.toHaveBeenCalled();
    fireEvent.click(expander);
    fireEvent.click(expander);
    expect(screen.getByLabelText('Your note')).toHaveValue('meet at the rail');
  });

  it('calls saveReminder when a reminder option is selected', async () => {
    const user = userEvent.setup();
    await renderFull(<DetailPanel {...defaultProps} />);
    await user.click(screen.getByRole('button', { name: /Remind me/ }));
    await user.click(screen.getByRole('button', { name: 'Remind me 15 minutes before' }));
    expect(mockSaveReminder).toHaveBeenCalledWith('fest-1', 'set-1', 15);
  });

  it('hands the set start to the reminder chips, so a time that has passed is not saved', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 7, 15, 19, 40) });
    try {
      vi.mocked(useDetailPanelData).mockReturnValue({
        ...defaultDetailData(),
        currentFestival: { id: 'fest-1', name: 'Test Fest', timeZone: 'UTC' } as ReturnType<typeof useDetailPanelData>['currentFestival'],
        festivalDays: [{ date: '2026-08-15' }] as ReturnType<typeof useDetailPanelData>['festivalDays'],
      });
      await renderFull(<DetailPanel {...defaultProps} set={makeSet({ dayIndex: 0, startTime: '20:00' })} />);
      fireEvent.click(screen.getByRole('button', { name: /Remind me/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Remind me 30 minutes before' }));
      expect(mockSaveReminder).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Remind me 15 minutes before' }));
      await vi.waitFor(() => expect(mockSaveReminder).toHaveBeenCalledWith('fest-1', 'set-1', 15));
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears the reminder (null) when the active option is clicked', async () => {
    const user = userEvent.setup();
    vi.mocked(useDetailPanelData).mockReturnValue({
      ...defaultDetailData(),
      myReminder: 30,
    });
    await renderFull(<DetailPanel {...defaultProps} />);
    await user.click(screen.getByRole('button', { name: /Reminder 30 min/ }));
    await user.click(screen.getByRole('button', { name: 'Remind me 30 minutes before' }));
    expect(mockSaveReminder).toHaveBeenCalledWith('fest-1', 'set-1', null);
  });

  it('says why the controls are disabled in an archived festival, and says nothing otherwise', () => {
    const { unmount } = render(<DetailPanel {...defaultProps} />);
    expect(screen.queryByText('This festival has ended. Picks and notes are read-only.')).not.toBeInTheDocument();
    unmount();
    readOnlyMock.value = true;
    vi.mocked(useDetailPanelData).mockReturnValue({ ...defaultDetailData(), myPick: 'must' });
    render(<DetailPanel {...defaultProps} />);
    expect(screen.getByRole('status', { name: '' })).toHaveTextContent('This festival has ended. Picks and notes are read-only.');
  });

  it('says why the note is locked on an archived set with a note and no pick', () => {
    readOnlyMock.value = true;
    vi.mocked(useDetailPanelData).mockReturnValue({
      ...defaultDetailData(),
      currentProfile: { id: 'prof-1', picks: {}, notes: { 'set-1': 'rail' } } as never,
    });
    render(<DetailPanel {...defaultProps} />);
    expect(screen.getByRole('status', { name: '' })).toHaveTextContent('This festival has ended. Picks and notes are read-only.');
  });

  it('offers a rating for a played set, but not once the festival is archived', () => {
    vi.mocked(hasSetStarted).mockReturnValue(true);
    const { unmount } = render(<DetailPanel {...defaultProps} />);
    expect(screen.getByRole('heading', { name: 'Rate this set' })).toBeInTheDocument();
    unmount();
    readOnlyMock.value = true;
    render(<DetailPanel {...defaultProps} />);
    expect(screen.queryByRole('heading', { name: 'Rate this set' })).not.toBeInTheDocument();
  });

  it('shows no clash to settle on an archived festival', () => {
    const { unmount } = render(<DetailPanel {...defaultProps} />);
    expect(screen.getByText('Clash Clear')).toBeInTheDocument();
    unmount();
    readOnlyMock.value = true;
    render(<DetailPanel {...defaultProps} />);
    expect(screen.queryByText('Clash Clear')).not.toBeInTheDocument();
  });

  it('shows no clash to settle on a set that has ended, and keeps the pick buttons', () => {
    statusMock.value = { status: 'past', label: 'Ended' };
    try {
      render(<DetailPanel {...defaultProps} />);
      expect(screen.queryByText('Clash Clear')).not.toBeInTheDocument();
      expect(screen.getByText('Pick Must')).toBeInTheDocument();
    } finally {
      statusMock.value = null;
    }
  });

  it('says nothing about read-only when an archived set holds no pick and no note', () => {
    readOnlyMock.value = true;
    render(<DetailPanel {...defaultProps} />);
    expect(screen.queryByText('This festival has ended. Picks and notes are read-only.')).not.toBeInTheDocument();
  });

  it('shows the old slot under the time when the set moved', () => {
    moveMock.value = { chip: 'Moved', line: 'Moved from Sat 10:00 PM, Sahara', a11y: 'Moved from Saturday 10:00 PM, Sahara' };
    render(<DetailPanel {...defaultProps} />);
    const line = screen.getByTestId('set-moved');
    expect(line).not.toHaveAttribute('aria-label');
    expect(screen.getByText('Moved from Sat 10:00 PM, Sahara')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('Moved from Saturday 10:00 PM, Sahara')).toHaveClass('sr-only');
  });

  it('shows no moved line when the set did not move', () => {
    moveMock.value = null;
    render(<DetailPanel {...defaultProps} />);
    expect(screen.queryByTestId('set-moved')).toBeNull();
  });

  it('shows an error toast and resets busy when saveReminder rejects', async () => {
    const user = userEvent.setup();
    mockSaveReminder.mockRejectedValueOnce(new Error('network'));
    await renderFull(<DetailPanel {...defaultProps} />);
    await user.click(screen.getByRole('button', { name: /Remind me/ }));
    const btn = screen.getByRole('button', { name: 'Remind me 5 minutes before' });
    await user.click(btn);
    expect(mockSaveReminder).toHaveBeenCalledWith('fest-1', 'set-1', 5);
    expect(mockToast).toHaveBeenCalledWith("Couldn't save your reminder. Try again.", 'error');
    // handleReminderClick clears reminderBusy in finally, so the buttons
    // become interactive again (not stuck disabled).
    expect(screen.getByRole('button', { name: 'Remind me 5 minutes before' })).not.toBeDisabled();
  });

  it('puts the pick control right under the time line, ahead of Also plays and the stage context', async () => {
    await renderFull(<DetailPanel {...defaultProps} />);
    const when = screen.getByTestId('set-when');
    const picker = screen.getByTestId('priority-picker');
    const also = screen.getByTestId('also-plays');
    expect(when.compareDocumentPosition(picker) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(picker.compareDocumentPosition(also) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('puts the time line above the artist header', () => {
    render(<DetailPanel {...defaultProps} />);
    const header = screen.getByTestId('artist-header');
    expect(screen.getByTestId('set-when').compareDocumentPosition(header) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('only reserves the tall top inset on the side panel, where the share and close buttons sit above the content', () => {
    render(<DetailPanel {...defaultProps} />);
    const scroller = screen.getByTestId('set-when').closest('div.overflow-hidden, div.overflow-y-auto')!;
    expect(scroller.className).toContain('pt-3');
    expect(scroller.className).toContain('lg:pt-[72px]');
  });

  it('View as starts the filter, closes the sheet and stays put on a schedule path', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    await renderFull(<DetailPanel {...defaultProps} onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'View as Ana' }));
    expect(mockViewAs.start).toHaveBeenCalledWith('p2');
    expect(onClose).toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalledWith({ to: '/' });
  });

  it('View as navigates to the schedule from a non-schedule path', async () => {
    mockPathname.value = '/picks';
    const user = userEvent.setup();
    await renderFull(<DetailPanel {...defaultProps} />);
    await user.click(screen.getByRole('button', { name: 'View as Ana' }));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/' });
  });
});
