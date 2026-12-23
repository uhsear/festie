import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import { useAuthStore } from '@festie/shared/stores';

const passthrough = vi.hoisted(() => ({ children }: { children?: unknown }) => children as never);
vi.mock('vaul', () => ({
  Drawer: {
    Root: passthrough,
    Portal: passthrough,
    Overlay: () => null,
    Content: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    Title: passthrough,
    Description: passthrough,
  },
}));
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }) }));
vi.mock('../../hooks/useUndoNotifier', () => ({ useUndoNotifier: () => ({}) }));
vi.mock('../../hooks/useSetStatus', () => ({ useNow: () => 0, useSetStatus: () => null }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn(), useLocation: () => ({ pathname: '/' }) }));
vi.mock('@festie/shared/stores/festivalStore', () => ({
  useFestivalStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ stages: [{ id: 'stage-1', latitude: 28.5, longitude: -81.4 }] }),
}));
vi.mock('@festie/shared/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@festie/shared/hooks')>()),
  useSpotifyPreview: () => ({ status: 'ready', preview: null }),
  usePickClear: () => vi.fn(),
  useCanPick: () => true,
  useFestivalReadOnly: () => false,
  useSetMove: () => null,
  useViewAs: () => ({ target: null, start: vi.fn(), clear: vi.fn(), canView: () => false }),
  useDebouncedNote: () => ({ value: '', setValue: vi.fn(), status: 'idle', retry: vi.fn() }),
}));
vi.mock('./useDetailPanelData', () => ({
  useDetailPanelData: () => ({
    currentFestival: { id: 'fest-1', name: 'Test Fest' },
    festivalDays: [],
    currentProfile: { id: 'prof-1', picks: {}, notes: {} },
    artistName: 'Daft Punk',
    artistLinks: [],
    allGenres: [],
    conflicts: [],
    others: [],
    crewNotes: [],
    whoTitle: "Who's going",
    whoTotal: 0,
  }),
}));

const stub = vi.hoisted(() => (name: string) => ({ default: () => <div data-testid="part">{name}</div> }));
vi.mock('./DetailArtistHeader', () => ({ default: () => null }));
vi.mock('./DetailPriorityPicker', () => ({ default: () => null }));
vi.mock('./ClashPrompt', () => ({ default: () => null }));
vi.mock('./ReportSetDialog', () => ({ default: () => null }));
vi.mock('./DetailSpotifySection', () => stub('listen'));
vi.mock('./DetailCrewSection', () => stub('who'));
vi.mock('./DetailNotesSection', () => stub('crew-note'));
vi.mock('./DetailReminderNotePanel', () => stub('note-panel'));
vi.mock('./AlsoPlaysSection', () => stub('also-plays'));
vi.mock('./SetContextSection', () => stub('context'));
vi.mock('./AlsoPickedSection', () => stub('also-picked'));
vi.mock('./DetailArtistLinks', () => stub('links'));

import DetailPanel from './DetailPanel';

describe('DetailPanel section order', () => {
  it('runs from the stage map through who is going to the report button', () => {
    useAuthStore.setState({ user: { id: 'u1', username: 'asir' } } as never);
    const set = makeFestivalSet({
      artist: 'Daft Punk',
      artists: [{ name: 'Daft Punk', links: { spotify: 'https://open.spotify.com/artist/abc123' } }],
    });
    const { container } = render(<DetailPanel set={set} onClose={vi.fn()} />);
    const wanted = [
      screen.getByRole('button', { name: 'Show stage on map' }),
      ...screen.getAllByTestId('part'),
      screen.getByRole('button', { name: 'Report a problem with this set' }),
    ];
    expect(wanted.map((el) => el.textContent?.trim())).toEqual([
      'Show stage on map',
      'listen',
      'who',
      'crew-note',
      'note-panel',
      'also-plays',
      'context',
      'also-picked',
      'links',
      'Report a problem with this set',
    ]);
    const report = wanted[wanted.length - 1]!;
    expect(screen.getByText('links').compareDocumentPosition(report) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(wanted[0]!.compareDocumentPosition(screen.getByText('listen')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Every section renders here, so this only catches two dividers written back to back, not one left by an empty section.
    expect(container.querySelector('hr + hr')).toBeNull();
  });
});
