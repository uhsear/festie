import { describe, it, expect, vi, beforeAll } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';
import ArtistSheetHost from './ArtistSheetHost';

// jsdom has no pointer capture; vaul calls it on pointerdown inside the sheet.
beforeAll(() => {
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
});

// jsdom 31 applies vaul's exit animations but never fires animationend, so Radix keeps them mounted.
const finishExit = () =>
  document.querySelectorAll('[data-state="closed"]').forEach((el) => {
    const end = Object.assign(new Event('animationend', { bubbles: true }), { animationName: getComputedStyle(el).animationName });
    act(() => void el.dispatchEvent(end));
  });

describe('ArtistSheetHost', () => {
  it('renders nothing until an artist is opened', () => {
    useArtistSheetStore.setState({ isOpen: false, target: null });
    render(<ArtistSheetHost />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens on the store, plays the exit when closed, and gives focus back to the control that opened it', async () => {
    const user = userEvent.setup();
    useArtistSheetStore.setState({ isOpen: false, target: null });
    render(
      <>
        <button type="button" onClick={() => useArtistSheetStore.getState().open({ title: 'Ada Lovelace', artists: [{ name: 'Ada Lovelace', genres: ['Ambient'] }] })}>
          Ada
        </button>
        <ArtistSheetHost />
      </>,
    );
    await user.click(screen.getByRole('button', { name: 'Ada' }));
    expect(await screen.findByRole('dialog', { name: 'Ada Lovelace' })).toHaveAttribute('data-state', 'open');
    // The dialog title is the only place a lone artist is named.
    expect(screen.queryByText('Ada Lovelace', { selector: 'span' })).not.toBeInTheDocument();

    await user.keyboard('{Escape}');
    // Still in the tree, content intact: the exit animation is playing.
    expect(useArtistSheetStore.getState().isOpen).toBe(false);
    expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'closed');
    expect(screen.getByRole('heading', { name: 'Ada Lovelace' })).toBeInTheDocument();
    expect(screen.getByText('Ambient')).toBeInTheDocument();
    await waitFor(() => {
      finishExit();
      expect(screen.getByRole('button', { name: 'Ada' })).toHaveFocus();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says so when nothing is known about an artist, and only then', async () => {
    const empty = 'No links or genres for this artist yet.';
    useArtistSheetStore.setState({ isOpen: true, target: { title: 'Ada', artists: [{ name: 'Ada' }] } });
    render(<ArtistSheetHost />);
    expect(await screen.findByText(empty)).toBeInTheDocument();
    act(() => useArtistSheetStore.setState({ target: { title: 'Bea', artists: [{ name: 'Bea', genres: ['house'] }] } }));
    expect(screen.queryByText(empty)).not.toBeInTheDocument();
  });

  it('shows the artist name under a billed name that differs, and no second Spotify link', async () => {
    const spotify = 'https://open.spotify.com/artist/abc123';
    useArtistSheetStore.setState({
      isOpen: true,
      target: { title: 'Ada (Live)', artists: [{ name: 'Ada', genres: ['house'], links: { spotify } }] },
    });
    render(<ArtistSheetHost />);
    expect(await screen.findByRole('heading', { name: 'Ada (Live)' })).toBeInTheDocument();
    expect(screen.getByText('Ada', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Listen on Spotify' })).toHaveAttribute('href', spotify);
    expect(screen.queryByRole('link', { name: 'Ada on Spotify' })).not.toBeInTheDocument();
  });
});
